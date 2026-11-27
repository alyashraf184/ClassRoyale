# P7 ↔ P6 data contract (confirmed against Person 6's code, 27 Nov 2026)

Person 6's extra-hours code (reqs 83–97) is on `main`: model `server/src/models/ExtraHoursRequest.js`, routes `server/src/routes/extraHoursRoutes.js`. P7's first version (15 Nov) was built against guessed collections (`extra_hours_payments`, `extra_hours_deferred_charges`) that were never created; this file now describes what Person 6 actually stores.

All P6 names live in **one P7 file**: `server/src/services/financialRecordSources.js`. P7 never edits Person 6's files. Requirements 98–101 and 127 only read; requirement 102 writes the request status (see below).

## One collection, two kinds of charge

Every charge lives on its request in `extra_hours_requests`. The financial record ID **is** the request `_id`.

| P7 field | Person 6 field |
| --- | --- |
| Student | `student` (ObjectId → `users`) |
| Request | `_id` |
| Amount | `totalCostMinor` (integer piastres, as `WalletTransaction.amountMinor`) |
| Reference | `paymentReference` (`WALLET-<wallet tx id>`, `GW-…`, `INST-…`) |
| Relevant date | `updatedAt` (Person 6 stores no separate payment date), falling back to `createdAt` |
| Status | `status`, as stored |
| Hours requested (details) | `totalCreditHours` |
| Submitted / decided (details) | `createdAt` / `coordinatorDecisionAt` |
| Settled by (details) | `settlementOption` |

| P7 source | Person 6 `settlementOption` | Statuses shown |
| --- | --- | --- |
| `payment` (settlement option `pay_now`, reference type `transaction`) | `Wallet`, `Gateway` | `Paid`, `Refunded` |
| `deferred_charge` (`defer_to_next_installment`, reference type `deferred`) | `Installment` | `Deferred`, `Cancelled` |

Requests in any other state (`Pending`, `Approved`, `Awaiting Payment Choice`, `Rejected`, `Withdrawn`) are not financial records.

## What requirement 102 writes

- `extra_hours_requests.status`: `Paid` → `Refunded`, `Deferred` → `Cancelled` (both values are already in Person 6's `EXTRA_HOURS_STATUSES`). Nothing else on the request changes.
- `wallettransactions`: one `refund` credit for a paid charge, through `postWalletTransaction` (source `ExtraHoursRequest` / request id).
- `schedule_drafts` (open drafts only) and `courseofferings.groups.assignedCount`: the request's courses are removed and their seats released.
- `extra_hours_reversals` (P7's own collection): the retained history.

Person 6's code already ignores `Refunded`/`Cancelled` requests when counting extra hours (`draftCreditHours.js` only counts `Paid`/`Deferred`), so no change on their side is needed.

## Open points for Person 6

1. A real settlement date (`settledAt`) on the request would make the record date stable; P7 would then read it instead of `updatedAt` (one line in `financialRecordSources.js`).
2. There is no separate installment document; "removed from the next installment" means the request is no longer `Deferred`. If an installment model is added later, requirement 102 should also remove the charge from it.
