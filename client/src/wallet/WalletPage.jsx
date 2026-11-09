import { useEffect, useRef, useState } from 'react';
import '../advising/advising.css';
import './wallet.css';
import LoadingState from '../components/LoadingState.jsx';

const PAGE_SIZE = 20;
const KIND_LABELS = { refund: 'Refund', payment: 'Payment' };
const egp = new Intl.NumberFormat('en-EG', { style: 'currency', currency: 'EGP' });

// The ONLY place money is formatted. Amounts arrive as whole piastres and are split with
// integer arithmetic, so no fractional pound is ever computed in floating point.
function formatMoney(minor) {
  const absolute = Math.abs(minor);
  const pounds = Math.trunc(absolute / 100);
  const piastres = absolute % 100;
  const text = egp.formatToParts(pounds).map((part) => {
    if (part.type === 'fraction') return String(piastres).padStart(2, '0');
    return part.value;
  }).join('');
  return minor < 0 ? `−${text}` : text;
}

function cairoTime(value) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' }).format(new Date(value));
}

export default function WalletPage({ onBack, onSessionExpired }) {
  const [wallet, setWallet] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState('');
  const heading = useRef(null);

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      setMoreError('');
      try {
        const summaryResponse = await fetch('/api/wallet/me', { credentials: 'include', signal: controller.signal });
        if (summaryResponse.status === 401) { onSessionExpired(); return; }
        const summary = await summaryResponse.json();
        if (!summaryResponse.ok) throw new Error(summary.error || 'Unable to load your wallet.');
        const historyResponse = await fetch(`/api/wallet/me/transactions?limit=${PAGE_SIZE}`, { credentials: 'include', signal: controller.signal });
        if (historyResponse.status === 401) { onSessionExpired(); return; }
        const history = await historyResponse.json();
        if (!historyResponse.ok) throw new Error(history.error || 'Unable to load your wallet transactions.');
        if (!controller.signal.aborted) {
          setWallet(summary.wallet);
          setTransactions(history.transactions);
          setNextCursor(history.nextCursor);
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [refresh]);

  async function loadMore() {
    setLoadingMore(true);
    setMoreError('');
    try {
      const response = await fetch(`/api/wallet/me/transactions?before=${encodeURIComponent(nextCursor)}&limit=${PAGE_SIZE}`, { credentials: 'include' });
      if (response.status === 401) { onSessionExpired(); return; }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to load more transactions.');
      setTransactions((current) => [...current, ...result.transactions.filter((entry) => !current.some((shown) => shown.id === entry.id))]);
      setNextCursor(result.nextCursor);
    } catch (failure) {
      setMoreError(failure.message);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <section className="advising-students-page wallet-page" aria-labelledby="wallet-title">
      <div className="advising-directory-heading">
        <div>
          <p className="eyebrow">MY WALLET</p>
          <h1 id="wallet-title" tabIndex={-1} ref={heading}>Wallet</h1>
        </div>
        <div className="advising-directory-actions">
          <button className="text-button" type="button" disabled={loading || loadingMore} onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
          <button className="text-button" type="button" onClick={onBack}>Back to overview</button>
        </div>
      </div>
      {loading ? <LoadingState label="Loading your wallet" /> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
      </div> : wallet && <>
        <div className="wallet-balance-card">
          <span className="wallet-balance-label">Current balance</span>
          <strong className="wallet-balance-amount">{formatMoney(wallet.balanceMinor)}</strong>
          <span className="wallet-balance-meta">
            {wallet.lastTransactionAt ? `Last updated ${cairoTime(wallet.lastTransactionAt)} (Cairo time)` : 'No transactions yet'}
            {' · '}{wallet.transactionCount} {wallet.transactionCount === 1 ? 'transaction' : 'transactions'}
          </span>
        </div>
        <section className="advising-detail-section" aria-labelledby="wallet-history-heading">
          <h2 id="wallet-history-heading">Transaction history</h2>
          {transactions.length === 0 ? <p>No wallet transactions yet.</p> : <>
            <div className="advising-directory-table-wrap" role="region" aria-label="Wallet transaction history" tabIndex={0}>
              <table className="advising-directory-table">
                <caption className="advising-directory-caption">Wallet transactions, newest first</caption>
                <thead><tr>
                  <th scope="col">Date (Cairo time)</th><th scope="col">Type</th><th scope="col">Related request or payment</th>
                  <th scope="col" className="wallet-number">Amount</th><th scope="col" className="wallet-number">Resulting balance</th>
                </tr></thead>
                <tbody>{transactions.map((entry) => {
                  const credit = entry.direction === 'credit';
                  return <tr key={entry.id}>
                    <td><time dateTime={entry.date}>{cairoTime(entry.date)}</time></td>
                    <td><span className={`status-badge ${credit ? 'wallet-credit' : 'wallet-debit'}`}>{KIND_LABELS[entry.kind] || entry.kind} · {credit ? 'credit' : 'debit'}</span></td>
                    <td className="wallet-related">
                      {entry.related.label || entry.related.requestTypeLabel || 'Not recorded'}
                      {entry.related.reference && <span className="wallet-reference">Reference {entry.related.reference}</span>}
                    </td>
                    {/* The sign carries the meaning; colour only reinforces it. */}
                    <td className={`wallet-number ${credit ? 'wallet-amount-credit' : 'wallet-amount-debit'}`}>
                      <span aria-hidden="true">{credit ? '+' : '−'}{formatMoney(entry.amountMinor)}</span>
                      <span className="wallet-sr-only">{credit ? 'Credit of' : 'Debit of'} {formatMoney(entry.amountMinor)}</span>
                    </td>
                    <td className="wallet-number">{formatMoney(entry.balanceAfterMinor)}</td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
            <div className="wallet-more">
              <p className="advising-filter-note" role="status">Showing {transactions.length} of {wallet.transactionCount} {wallet.transactionCount === 1 ? 'transaction' : 'transactions'}.</p>
              {nextCursor !== null && <button className="advising-search-button" type="button" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : 'Load more'}</button>}
              {moreError && <p className="advising-directory-error" role="alert">{moreError}</p>}
            </div>
          </>}
        </section>
      </>}
    </section>
  );
}
