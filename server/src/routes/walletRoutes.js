import { Router } from 'express';
import { ADVISING_REQUEST_TYPES } from '../models/AdvisingRequest.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { DEFAULT_WALLET_PAGE_SIZE, getWalletSummary, listWalletTransactions } from '../services/walletService.js';
import { sendError } from '../utils/userFacingError.js';

const router = Router();
// Requirement 89: view-only, for Advising Students, and always the session user. No route
// accepts a student id, and no route writes: entries are posted only by the wallet service.
router.use(requireAuth, requireRole('advising_student'));

// Query values must be plain positive whole numbers; anything else is refused.
function positiveInteger(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,14}$/.test(value)) return null;
  return Number(value);
}

router.get('/me', async (request, response) => {
  const wallet = await getWalletSummary(request.authenticatedUserId);
  return response.json({ wallet });
});

router.get('/me/transactions', async (request, response) => {
  const { before, limit } = request.query;
  const cursor = before === undefined ? null : positiveInteger(before);
  const size = limit === undefined ? DEFAULT_WALLET_PAGE_SIZE : positiveInteger(limit);
  if (before !== undefined && cursor === null) return response.status(400).json({ error: 'before must be a positive whole number.' });
  if (size === null) return response.status(400).json({ error: 'limit must be a positive whole number.' });

  const { transactions, nextCursor } = await listWalletTransactions(request.authenticatedUserId, { before: cursor, limit: size });
  return response.json({
    transactions: transactions.map((transaction) => ({
      id: transaction._id,
      date: transaction.occurredAt,
      direction: transaction.direction,
      kind: transaction.kind,
      amountMinor: transaction.amountMinor,
      balanceAfterMinor: transaction.balanceAfterMinor,
      currency: transaction.currency,
      related: {
        type: transaction.related?.type ?? null,
        label: transaction.related?.label ?? null,
        reference: transaction.related?.reference ?? null,
        requestType: transaction.related?.requestType ?? null,
        requestTypeLabel: ADVISING_REQUEST_TYPES[transaction.related?.requestType] ?? null,
      },
    })),
    nextCursor,
  });
});

// The wallet is read-only over HTTP: every other method and path ends here.
router.use((_request, response) => response.status(404).json({ error: 'Not found.' }));

router.use((error, _request, response, _next) => {
  console.error('Wallet request failed:', error.message);
  return sendError(response, error, 'loading your wallet', 500);
});

export default router;
