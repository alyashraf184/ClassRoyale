# P7 ↔ P6 data contract (ASSUMED — confirm with Person 6)

Requirement 98 (and later 99/100/101/127) reads Person 6's extra-hours data. That code (reqs 83–97) does **not exist on any branch yet** (checked 15 Nov 2026, `origin/main` @ `4119180`). P7 is therefore built against the assumptions below. **Every one of them is UNCONFIRMED.**

All P6 names live in **one file**: `server/src/services/financialRecordSources.js`. When P6 ships, update that file to match what they actually built, and nothing else in P7 should need to change. Until P6's collections exist, the financial-records endpoint returns an empty list. It does not error.

P7 only **reads** these collections. It doesn't import P6 models (none exist), doesn't register models for them, and never writes to them. It reads them with the raw MongoDB driver (`mongoose.connection.db.collection(name)`), so no duplicate schema is defined on the P7 side.

## Source 1 — paid extra-hours charge (settled now)

| Contract item | Assumed value |
| --- | --- |
| Collection | `extra_hours_payments` |
| `_id` | ObjectId, used as P7 `recordId` |
| Student | `student`: ObjectId → `users._id` |
| Request | `request`: ObjectId → the extra-hours request (`ExtraHoursRequest`, matching the name used in `seedWallet.js` / `wallet.test.js`) |
| Amount | `amountMinor`: integer piastres (1 EGP = 100), the same convention as `WalletTransaction.amountMinor` |
| Transaction reference | `transactionReference`: string |
| Relevant date | `paidAt`: Date, falling back to `createdAt` |
| Status | `status`: string, passed through as stored (req 102 will add refunded/cancelled) |
| Settlement option | Not stored. Implied by the source: `pay_now` |

## Source 2 — deferred extra-hours charge (added to next installment)

| Contract item | Assumed value |
| --- | --- |
| Collection | `extra_hours_deferred_charges` |
| `_id` | ObjectId, used as P7 `recordId` |
| Student | `student`: ObjectId → `users._id` |
| Request | `request`: ObjectId → the extra-hours request |
| Amount | `amountMinor`: integer piastres |
| Deferred-charge reference | `chargeReference`: string |
| Relevant date | `deferredAt`: Date, falling back to `createdAt` |
| Status | `status`: string, passed through as stored |
| Settlement option | Not stored. Implied by the source: `defer_to_next_installment` |

## Source 3 — the extra-hours request (req 101 details view only)

| Contract item | Assumed value |
| --- | --- |
| Collection | `extra_hours_requests` (model name `ExtraHoursRequest`) |
| `_id` | ObjectId, matching `request` on payments and deferred charges |
| Hours requested | `requestedHours`: Number |
| Request status | `status`: string, passed through as stored (how "cancelled" is stored is UNCONFIRMED) |
| Submitted date | `submittedAt`: Date, falling back to `createdAt` |
| Decision date | `decidedAt`: Date or null |
| Other dates | `createdAt` / `updatedAt` (Mongoose timestamps) |

Deferred charges are also assumed to carry `installment`, a string or ObjectId naming the installment the charge was added to. Req 102 needs this to remove the charge from the next installment. It is shown on the details view and is null if missing.

## Status values (req 100 status filter)

The contract above only says each source has a string `status`. The status filter needs a fixed list, so P7 assumes these values (UNCONFIRMED). They live in `FINANCIAL_RECORD_STATUSES` in `financialRecordSources.js`:

| Source | Assumed statuses |
| --- | --- |
| Payments | `paid` |
| Deferred charges | `pending` (not yet billed) |

The filter rejects any other value with 400. Records stored with other statuses still appear in the unfiltered list. Req 102's `refunded` / `cancelled` are computed by P7 and are not stored here.

## Other assumptions

- One document per settled charge. A request has at most one payment **or** one deferred charge. If it can have both, both appear as separate records (UNCONFIRMED whether that's desired).
- Currency is always EGP (`WALLET_CURRENCY`).
- The server runs MongoDB 4.4 or later (`$unionWith`). Atlas satisfies this.

## Questions for Person 6

1. Actual model and collection names for payments and deferred charges. Are they two collections, or one with a `settlementOption` field?
2. Field names for amount (piastres or EGP?), references, dates and status. What are the status enum values?
3. Is the settlement option stored on the request, on the charge, or implied by which collection the record is in?
