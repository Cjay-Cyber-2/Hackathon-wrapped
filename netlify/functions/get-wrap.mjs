import { wraps } from '../lib/sources.mjs';

export default async (req, context) => {
  const id = context.params?.id;
  if (!id || !/^[a-z0-9]{6,12}$/.test(id)) return Response.json({ error: 'Not found' }, { status: 404 });
  const st = wraps();
  const wrap = st ? await st.get(id, { type: 'json' }).catch(() => null) : null;
  if (!wrap) return Response.json({ error: 'Not found' }, { status: 404 });
  return Response.json(wrap, { headers: { 'cache-control': 'public, max-age=300' } });
};

export const config = { path: '/api/wraps/:id', method: 'GET' };
