import { useEffect } from 'react';

// Person 7: how long typing must pause before a search is applied.
export const SEARCH_DELAY_MS = 300;

// Applies the typed search SEARCH_DELAY_MS after the last change: setSearch(next) and back to
// page 1. Only a real change from the applied `search` starts a new search, never the first
// load, so a page chosen meanwhile (e.g. "Next page" right after opening, or a page restored
// from the URL) is kept. Without search text the field is irrelevant, so changing it alone
// applies nothing. setSearch and setPage are React state setters (stable between renders).
export default function useDebouncedSearch(searchText, searchField, search, setSearch, setPage) {
  useEffect(() => {
    const q = searchText.trim();
    const next = { q, field: q ? searchField : 'any' };
    if (next.q === search.q && next.field === search.field) return undefined;
    const timer = setTimeout(() => {
      setSearch(next);
      // A new search always starts from the first page.
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchText, searchField, search, setSearch, setPage]);
}
