// Gmail adapter: reads only a selected label, never silently falls back to the entire inbox.
// Access tokens must be supplied by a future server-side OAuth token manager.
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
export const GMAIL_SCOPES = Object.freeze([
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
]);

export function gmailAuthorizationUrl({ clientId, redirectUri, state }) {
  if (!clientId || !redirectUri || !state || state.length < 24) throw new Error('Missing OAuth configuration/state');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  for (const [k,v] of Object.entries({client_id: clientId, redirect_uri: redirectUri,
    response_type: 'code', scope: GMAIL_SCOPES.join(' '), access_type: 'offline',
    prompt: 'consent', state})) url.searchParams.set(k,v);
  return url.toString();
}

export function createGmailReader({ fetchImpl = globalThis.fetch, token, labelId }) {
  if (!token || !labelId) throw new Error('Token and explicit Gmail label are required');
  async function get(path) {
    const response = await fetchImpl(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`Gmail request failed: ${response.status}`);
    return response.json();
  }
  return {
    async listPage(pageToken) {
      const params = new URLSearchParams({ maxResults: '50' });
      params.append('labelIds', labelId);
      if (pageToken) params.set('pageToken', pageToken);
      const result = await get(`/messages?${params}`);
      return { ids: (result.messages || []).map(x => x.id), nextPageToken: result.nextPageToken || null };
    },
    async getMessage(id) {
      if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Invalid Gmail message ID');
      return get(`/messages/${encodeURIComponent(id)}?format=full`);
    },
  };
}
