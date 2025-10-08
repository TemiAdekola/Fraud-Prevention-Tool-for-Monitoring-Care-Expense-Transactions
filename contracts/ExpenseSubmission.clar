(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-AMOUNT u101)
(define-constant ERR-INVALID-DESCRIPTION u102)
(define-constant ERR-INVALID-CATEGORY u103)
(define-constant ERR-INVALID-TIMESTAMP u104)
(define-constant ERR-EXPENSE-ALREADY-EXISTS u105)
(define-constant ERR-EXPENSE-NOT-FOUND u106)
(define-constant ERR-INVALID-STATUS u107)
(define-constant ERR-STATUS-UPDATE-NOT-ALLOWED u108)
(define-constant ERR-INVALID-ATTACHMENT u109)
(define-constant ERR-MAX-EXPENSES-EXCEEDED u110)
(define-constant ERR-INVALID-CURRENCY u111)
(define-constant ERR-INVALID-RECIPIENT u112)
(define-constant ERR-AUTHORITY-NOT-VERIFIED u113)
(define-constant ERR-INVALID-UPDATE-PARAM u114)
(define-constant ERR-INVALID-MIN-AMOUNT u115)
(define-constant ERR-INVALID-MAX-AMOUNT u116)
(define-constant ERR-EXPENSE-UPDATE-NOT-ALLOWED u117)
(define-constant ERR-INVALID-LOCATION u118)

(define-data-var next-expense-id uint u0)
(define-data-var max-expenses uint u10000)
(define-data-var submission-fee uint u500)
(define-data-var authority-contract (optional principal) none)
(define-data-var min-amount uint u1)
(define-data-var max-amount uint u1000000)

(define-map expenses
  uint
  {
    submitter: principal,
    amount: uint,
    description: (string-ascii 256),
    category: (string-ascii 50),
    timestamp: uint,
    status: uint,
    attachment: (optional (buff 1024)),
    currency: (string-ascii 10),
    recipient: principal,
    location: (optional (string-ascii 100))
  }
)

(define-map expenses-by-submitter
  principal
  (list 100 uint)
)

(define-map expense-updates
  uint
  {
    update-amount: uint,
    update-description: (string-ascii 256),
    update-timestamp: uint,
    updater: principal
  }
)

(define-read-only (get-expense (id uint))
  (map-get? expenses id)
)

(define-read-only (get-expense-updates (id uint))
  (map-get? expense-updates id)
)

(define-read-only (get-expenses-by-submitter (submitter principal))
  (default-to (list) (map-get? expenses-by-submitter submitter))
)

(define-private (validate-amount (amount uint))
  (let ((min (var-get min-amount)) (max (var-get max-amount)))
    (if (and (>= amount min) (<= amount max))
      (ok true)
      (err ERR-INVALID-AMOUNT)
    )
  )
)

(define-private (validate-description (desc (string-ascii 256)))
  (if (and (> (len desc) u0) (<= (len desc) u256))
    (ok true)
    (err ERR-INVALID-DESCRIPTION)
  )
)

(define-private (validate-category (cat (string-ascii 50)))
  (if (or (is-eq cat "medical") (is-eq cat "caregiving") (is-eq cat "therapy") (is-eq cat "misc"))
    (ok true)
    (err ERR-INVALID-CATEGORY)
  )
)

(define-private (validate-timestamp (ts uint))
  (if (<= ts block-height)
    (ok true)
    (err ERR-INVALID-TIMESTAMP)
  )
)

(define-private (validate-attachment (attach (optional (buff 1024))))
  (match attach
    data (if (<= (len data) u1024) (ok true) (err ERR-INVALID-ATTACHMENT))
    (ok true)
  )
)

(define-private (validate-currency (cur (string-ascii 10)))
  (if (or (is-eq cur "STX") (is-eq cur "USD") (is-eq cur "BTC"))
    (ok true)
    (err ERR-INVALID-CURRENCY)
  )
)

(define-private (validate-recipient (rec principal))
  (if (not (is-eq rec tx-sender))
    (ok true)
    (err ERR-INVALID-RECIPIENT)
  )
)

(define-private (validate-location (loc (optional (string-ascii 100))))
  (match loc
    l (if (and (> (len l) u0) (<= (len l) u100)) (ok true) (err ERR-INVALID-LOCATION))
    (ok true)
  )
)

(define-private (validate-principal (p principal))
  (if (not (is-eq p 'SP000000000000000000002Q6VF78))
    (ok true)
    (err ERR-NOT-AUTHORIZED)
  )
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (try! (validate-principal contract-principal))
    (asserts! (is-none (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-max-expenses (new-max uint))
  (begin
    (asserts! (> new-max u0) (err ERR-INVALID-UPDATE-PARAM))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set max-expenses new-max)
    (ok true)
  )
)

(define-public (set-submission-fee (new-fee uint))
  (begin
    (asserts! (>= new-fee u0) (err ERR-INVALID-UPDATE-PARAM))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set submission-fee new-fee)
    (ok true)
  )
)

(define-public (set-min-amount (new-min uint))
  (begin
    (asserts! (> new-min u0) (err ERR-INVALID-MIN-AMOUNT))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set min-amount new-min)
    (ok true)
  )
)

(define-public (set-max-amount (new-max uint))
  (begin
    (asserts! (> new-max (var-get min-amount)) (err ERR-INVALID-MAX-AMOUNT))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set max-amount new-max)
    (ok true)
  )
)

(define-public (submit-expense
  (amount uint)
  (description (string-ascii 256))
  (category (string-ascii 50))
  (expense-timestamp uint)
  (attachment (optional (buff 1024)))
  (currency (string-ascii 10))
  (recipient principal)
  (location (optional (string-ascii 100)))
)
  (let (
    (next-id (var-get next-expense-id))
    (current-max (var-get max-expenses))
    (authority (var-get authority-contract))
    (submitter tx-sender)
    (current-list (get-expenses-by-submitter submitter))
  )
    (asserts! (< next-id current-max) (err ERR-MAX-EXPENSES-EXCEEDED))
    (try! (validate-amount amount))
    (try! (validate-description description))
    (try! (validate-category category))
    (try! (validate-timestamp expense-timestamp))
    (try! (validate-attachment attachment))
    (try! (validate-currency currency))
    (try! (validate-recipient recipient))
    (try! (validate-location location))
    (asserts! (is-none (map-get? expenses next-id)) (err ERR-EXPENSE-ALREADY-EXISTS))
    (let ((authority-recipient (unwrap! authority (err ERR-AUTHORITY-NOT-VERIFIED))))
      (try! (stx-transfer? (var-get submission-fee) tx-sender authority-recipient))
    )
    (map-set expenses next-id
      {
        submitter: submitter,
        amount: amount,
        description: description,
        category: category,
        timestamp: block-height,
        status: u0,
        attachment: attachment,
        currency: currency,
        recipient: recipient,
        location: location
      }
    )
    (map-set expenses-by-submitter submitter (unwrap-panic (as-max-len? (append current-list next-id) u100)))
    (var-set next-expense-id (+ next-id u1))
    (print { event: "expense-submitted", id: next-id })
    (ok next-id)
  )
)

(define-public (update-expense
  (expense-id uint)
  (update-amount uint)
  (update-description (string-ascii 256))
)
  (let ((expense (map-get? expenses expense-id)))
    (match expense
      e
        (begin
          (asserts! (is-eq (get submitter e) tx-sender) (err ERR-NOT-AUTHORIZED))
          (asserts! (is-eq (get status e) u0) (err ERR-EXPENSE-UPDATE-NOT-ALLOWED))
          (try! (validate-amount update-amount))
          (try! (validate-description update-description))
          (map-set expenses expense-id
            (merge e
              {
                amount: update-amount,
                description: update-description,
                timestamp: block-height
              }
            )
          )
          (map-set expense-updates expense-id
            {
              update-amount: update-amount,
              update-description: update-description,
              update-timestamp: block-height,
              updater: tx-sender
            }
          )
          (print { event: "expense-updated", id: expense-id })
          (ok true)
        )
      (err ERR-EXPENSE-NOT-FOUND)
    )
  )
)

(define-public (get-expense-count)
  (ok (var-get next-expense-id))
)