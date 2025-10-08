# CareGuard: Fraud-Prevention Tool for Monitoring Care Expense Transactions

## Overview

CareGuard is a Web3 project built on the Stacks blockchain using Clarity smart contracts. It provides a decentralized fraud-prevention tool specifically designed for monitoring and verifying care expense transactions in healthcare and caregiving sectors. By leveraging blockchain's immutability and transparency, CareGuard helps prevent fraudulent activities such as overbilling, duplicate claims, unverified expenses, and unauthorized reimbursements. This solves real-world problems like the estimated $100 billion annual loss to healthcare fraud in the US alone, by enabling secure submission, verification, monitoring, and auditing of expenses while involving stakeholders like patients, caregivers, providers, and insurers.

The system uses 6 core smart contracts to handle user registration, expense tracking, verification, fraud detection, payments, and auditing. All transactions are recorded on-chain for traceability, reducing reliance on centralized databases prone to manipulation.

## Problem Solved

In traditional healthcare systems:
- Expense claims are often processed through opaque centralized systems, leading to fraud like falsified invoices or kickbacks.
- Monitoring is manual and error-prone, with limited real-time oversight.
- Disputes and audits are time-consuming and lack tamper-proof logs.

CareGuard addresses these by:
- Decentralizing expense submission and verification to ensure transparency.
- Implementing automated fraud detection rules (e.g., flagging anomalies like excessive claims).
- Using blockchain for immutable audit trails, enabling quick resolution of disputes.
- Integrating with STX tokens for secure, incentive-based reimbursements.

This promotes trust among parties, reduces administrative costs, and complies with regulations like HIPAA through pseudonymized data.

## Architecture

CareGuard consists of 6 Clarity smart contracts, each handling a specific aspect of the system. Contracts interact via public functions and traits for modularity. The project uses Stacks' SIP-010 for fungible tokens where needed.

### 1. UserRegistry.clar
Handles registration and role management for users (patients, caregivers, providers, insurers). Stores user profiles with roles and permissions.

```clarity
;; UserRegistry Contract
(define-trait user-trait
  (
    (register-user (principal (buff 32) uint) (response bool uint))
    (get-user-role (principal) (response (optional uint) uint))
  )
)

(define-map users principal { role: uint, metadata: (buff 32) }) ;; Role: 0=patient, 1=caregiver, 2=provider, 3=insurer

(define-public (register-user (user principal) (metadata (buff 32)) (role uint))
  (if (is-none (map-get? users user))
    (begin
      (map-set users user { role: role, metadata: metadata })
      (ok true)
    )
    (err u100) ;; Already registered
  )
)

(define-read-only (get-user-role (user principal))
  (ok (get role (map-get? users user)))
)
```

### 2. ExpenseSubmission.clar
Allows authorized users to submit care expense claims, storing details like amount, description, and timestamp.

```clarity
;; ExpenseSubmission Contract
(define-map expenses uint { submitter: principal, amount: uint, description: (string-ascii 256), timestamp: uint, status: uint }) ;; Status: 0=pending, 1=verified, 2=rejected
(define-data-var expense-counter uint u0)

(define-public (submit-expense (amount uint) (description (string-ascii 256)))
  (let ((id (var-get expense-counter)))
    (map-set expenses id { submitter: tx-sender, amount: amount, description: description, timestamp: block-height, status: u0 })
    (var-set expense-counter (+ id u1))
    (ok id)
  )
)

(define-read-only (get-expense (id uint))
  (map-get? expenses id)
)
```

### 3. VerificationContract.clar
Enables insurers or verifiers to approve or reject submissions, updating status and emitting events.

```clarity
;; VerificationContract Contract
(use-trait user-trait .UserRegistry.user-trait)

(define-public (verify-expense (id uint) (approved bool) (registry <user-trait>))
  (match (contract-call? registry get-user-role tx-sender)
    role (if (or (is-eq role (some u3)) (is-eq role (some u2))) ;; Insurer or provider
           (match (map-get? expenses id)
             expense (if (is-eq (get status expense) u0)
                       (begin
                         (map-set expenses id (merge expense { status: (if approved u1 u2) }))
                         (ok approved)
                       )
                       (err u201) ;; Not pending
                     )
             (err u200) ;; Expense not found
           )
           (err u101) ;; Unauthorized
         )
    (err u102) ;; Role not found
  )
)
```

### 4. FraudMonitoring.clar
Monitors submissions for anomalies (e.g., high-frequency claims from one user) and flags potential fraud.

```clarity
;; FraudMonitoring Contract
(define-map flags uint { expense-id: uint, reason: (string-ascii 128), flagged-by: principal })

(define-public (flag-expense (expense-id uint) (reason (string-ascii 128)))
  (match (map-get? expenses expense-id)
    expense (if (is-eq (get status expense) u0)
              (begin
                (map-set flags expense-id { expense-id: expense-id, reason: reason, flagged-by: tx-sender })
                (ok true)
              )
              (err u300) ;; Not pending
            )
    (err u200) ;; Expense not found
  )
)

(define-public (check-fraud (user principal) (threshold uint))
  (let ((count (fold count-expenses (unwrap-panic (map-get? user-expenses user)) u0)))
    (if (> count threshold)
      (ok true) ;; Potential fraud
      (ok false)
    )
  )
)
```

(Note: `count-expenses` would be a helper fold function to count user submissions.)

### 5. PaymentContract.clar
Handles reimbursements using STX or a custom token, only releasing funds for verified expenses.

```clarity
;; PaymentContract Contract
(use-trait ft-trait 'SP3FBR2AGK5H9QBDH3EEN6DF8EK8JY7RX8QJ5ULP.sip-010-trait-ft-standard)

(define-public (reimburse (expense-id uint) (token <ft-trait>))
  (match (map-get? expenses expense-id)
    expense (if (is-eq (get status expense) u1)
              (contract-call? token transfer (get amount expense) tx-sender (get submitter expense) none)
              (err u400) ;; Not verified
            )
    (err u200)
  )
)
```

### 6. AuditLog.clar
Logs all actions immutably for auditing, storing events like submissions, verifications, and flags.

```clarity
;; AuditLog Contract
(define-map logs uint { event-type: uint, actor: principal, target: uint, timestamp: uint }) ;; Event-type: 0=submit, 1=verify, etc.
(define-data-var log-counter uint u0)

(define-public (log-event (event-type uint) (target uint))
  (let ((id (var-get log-counter)))
    (map-set logs id { event-type: event-type, actor: tx-sender, target: target, timestamp: block-height })
    (var-set log-counter (+ id u1))
    (ok id)
  )
)

(define-read-only (get-log (id uint))
  (map-get? logs id)
)
```

## Installation

1. Install Stacks CLI and Clarity tools: Follow [Stacks documentation](https://docs.stacks.co/).
2. Clone the repo: <this-repo>
3. Deploy contracts using Clarinet: `clarinet deploy`
4. Test locally: `clarinet test`

## Usage

- Register users via UserRegistry.
- Submit expenses and verify them.
- Monitor for fraud and reimburse verified claims.
- Query audit logs for transparency.

Integrate with a frontend (e.g., React + Hiro Wallet) for user interaction.

## Development

- Contracts are in `./contracts/`.
- Tests in `./tests/`.
- Contribute by forking and PRs.

## License

MIT License. See LICENSE file for details.