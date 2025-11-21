(define-constant CONTRACT-OWNER tx-sender)
(define-constant ONE-DAY-BLOCKS u144)

(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-EXPENSE-NOT-FOUND u101)
(define-constant ERR-INVALID-AMOUNT u102)
(define-constant ERR-ALREADY-VERIFIED u103)
(define-constant ERR-INVALID-STATUS-TRANSITION u104)
(define-constant ERR-VERIFIER-REQUIRED u105)
(define-constant ERR-DISPUTE-WINDOW-CLOSED u106)
(define-constant ERR-DISPUTE-ALREADY-EXISTS u107)
(define-constant ERR-INVALID-EVIDENCE-HASH u108)
(define-constant ERR-DESCRIPTION-TOO-LONG u109)
(define-constant ERR-REASON-TOO-LONG u110)

(define-constant STATUS-PENDING u0)
(define-constant STATUS-APPROVED u1)
(define-constant STATUS-REJECTED u2)
(define-constant STATUS-DISPUTED u3)
(define-constant STATUS-FINALIZED u4)

(define-map expenses
  uint
  {
    submitter: principal,
    amount: uint,
    description: (string-ascii 512),
    evidence-hash: (buff 32),
    submitted-at: uint,
    status: uint,
    verified-by: (optional principal),
    verified-at: (optional uint),
    dispute-id: (optional uint),
    dispute-reason: (optional (string-ascii 512)),
    dispute-opened-at: (optional uint),
    finalized-at: (optional uint)
  }
)

(define-map verifiers principal bool)
(define-map verifier-stats principal { approved: uint, rejected: uint, disputed: uint })

(define-data-var expense-nonce uint u0)
(define-data-var dispute-window-blocks uint ONE-DAY-BLOCKS)
(define-data-var min-evidence-length uint u20)

(define-public (register-verifier (new-verifier principal))
  (begin
    (asserts! (is-eq tx-sender CONTRACT-OWNER) (err ERR-NOT-AUTHORIZED))
    (ok (map-set verifiers new-verifier true))
  )
)

(define-public (remove-verifier (verifier principal))
  (begin
    (asserts! (is-eq tx-sender CONTRACT-OWNER) (err ERR-NOT-AUTHORIZED))
    (ok (map-delete verifiers verifier))
  )
)

(define-public (submit-expense
    (amount uint)
    (description (string-ascii 512))
    (evidence-hash (buff 32)))
  (let ((id (var-get expense-nonce)))
    (asserts! (> amount u0) (err ERR-INVALID-AMOUNT))
    (asserts! (>= (len evidence-hash) (var-get min-evidence-length)) (err ERR-INVALID-EVIDENCE-HASH))
    (asserts! (<= (len description) u512) (err ERR-DESCRIPTION-TOO-LONG))
    (map-set expenses id
      {
        submitter: tx-sender,
        amount: amount,
        description: description,
        evidence-hash: evidence-hash,
        submitted-at: block-height,
        status: STATUS-PENDING,
        verified-by: none,
        verified-at: none,
        dispute-id: none,
        dispute-reason: none,
        dispute-opened-at: none,
        finalized-at: none
      }
    )
    (var-set expense-nonce (+ id u1))
    (print { event: "expense-submitted", id: id, submitter: tx-sender })
    (ok id)
  )
)

(define-private (is-verifier (who principal))
  (default-to false (map-get? verifiers who))
)

(define-public (verify-expense (expense-id uint) (approved bool) (notes (string-ascii 256)))
  (let ((expense (unwrap! (map-get? expenses expense-id) (err ERR-EXPENSE-NOT-FOUND))))
    (asserts! (is-verifier tx-sender) (err ERR-VERIFIER-REQUIRED))
    (asserts! (is-eq (get status expense) STATUS-PENDING) (err ERR-ALREADY-VERIFIED))
    (map-set expenses expense-id
      (merge expense
        {
          status: (if approved STATUS-APPROVED STATUS-REJECTED),
          verified-by: (some tx-sender),
          verified-at: (some block-height)
        }
      )
    )
    (map-set verifier-stats tx-sender
      (merge (default-to { approved: u0, rejected: u0, disputed: u0 } (map-get? verifier-stats tx-sender))
        (if approved
          { approved: (+ (get approved (default-to { approved: u0, rejected: u0, disputed: u0 } (map-get? verifier-stats tx-sender))) u1) }
          { rejected: (+ (get rejected (default-to { approved: u0, rejected: u0, disputed: u0 } (map-get? verifier-stats tx-sender))) u1) }
        )
      )
    )
    (print { event: (if approved "expense-approved" "expense-rejected"), id: expense-id, verifier: tx-sender })
    (ok true)
  )
)

(define-public (open-dispute (expense-id uint) (reason (string-ascii 512)))
  (let ((expense (unwrap! (map-get? expenses expense-id) (err ERR-EXPENSE-NOT-FOUND))))
    (asserts! (or (is-eq tx-sender (get submitter expense)) (is-verifier tx-sender)) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-eq (get status expense) STATUS-APPROVED) (err ERR-INVALID-STATUS-TRANSITION))
    (asserts! (is-none (get dispute-id expense)) (err ERR-DISPUTE-ALREADY-EXISTS))
    (asserts! (<= (- block-height (default-to u0 (get verified-at expense))) (var-get dispute-window-blocks)) (err ERR-DISPUTE-WINDOW-CLOSED))
    (asserts! (<= (len reason) u512) (err ERR-REASON-TOO-LONG))
    (map-set expenses expense-id
      (merge expense
        {
          status: STATUS-DISPUTED,
          dispute-id: (some block-height),
          dispute-reason: (some reason),
          dispute-opened-at: (some block-height)
        }
      )
    )
    (print { event: "dispute-opened", expense-id: expense-id, reason: reason })
    (ok true)
  )
)

(define-public (resolve-dispute (expense-id uint) (final-approved bool))
  (let ((expense (unwrap! (map-get? expenses expense-id) (err ERR-EXPENSE-NOT-FOUND))))
    (asserts! (is-verifier tx-sender) (err ERR-VERIFIER-REQUIRED))
    (asserts! (is-eq (get status expense) STATUS-DISPUTED) (err ERR-INVALID-STATUS-TRANSITION))
    (map-set expenses expense-id
      (merge expense
        {
          status: (if final-approved STATUS-APPROVED STATUS-REJECTED),
          verified-by: (some tx-sender),
          verified-at: (some block-height),
          finalized-at: (some block-height)
        }
      )
    )
    (print { event: "dispute-resolved", expense-id: expense-id, approved: final-approved })
    (ok true)
  )
)

(define-read-only (get-expense (expense-id uint))
  (map-get? expenses expense-id)
)

(define-read-only (get-verifier-stats (verifier principal))
  (default-to { approved: u0, rejected: u0, disputed: u0 } (map-get? verifier-stats verifier))
)

(define-read-only (is-verifier-role (who principal))
  (is-verifier who)
)

(define-read-only (get-expense-count)
  (ok (var-get expense-nonce))
)