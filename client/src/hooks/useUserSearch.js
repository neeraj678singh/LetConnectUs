import { useCallback, useEffect, useState } from "react";
import { searchUsers } from "../services/messaging.service.js";

// Debounced account search, used by the new-chat dialog and the group panel.
export function useUserSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) {
      setResults([]);
      setSearching(false);
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setError("");
      try {
        const response = await searchUsers(text);
        if (!cancelled) setResults(response?.data?.users || []);
      } catch (failure) {
        if (!cancelled) {
          setResults([]);
          setError(failure.message || "Could not search users.");
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const reset = useCallback(() => {
    setQuery("");
    setResults([]);
    setError("");
  }, []);

  return { query, setQuery, results, searching, error, reset };
}
