/* Tiny Supabase (PostgREST) client for the Worker. Uses the service_role key, which never leaves the server.
   Needs SUPABASE_URL (var) and SUPABASE_SERVICE_KEY (secret). Without them every call returns null and the
   site falls back to the built-in price list and email. */

export const hasDb = env => Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY);

async function call(env, path, { method = 'GET', body, prefer } = {}) {
  if (!hasDb(env)) return null;
  const res = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      'content-type': 'application/json',
      ...(prefer ? { prefer } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`Supabase ${method} ${path.split('?')[0]}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const text = await res.text();
  return text ? JSON.parse(text) : [];
}

export const dbInsert = (env, table, row) => call(env, table, { method: 'POST', body: row, prefer: 'return=minimal' });
export const dbUpdate = (env, table, filter, patch) => call(env, `${table}?${filter}`, { method: 'PATCH', body: patch, prefer: 'return=minimal' });
export const dbSelect = (env, table, query) => call(env, `${table}?${query}`);

/* Active products as a catalog { id: {name, price, ...} }, ordered by sort. null if no database or it fails. */
export async function loadCatalog(env) {
  try {
    const rows = await dbSelect(env, 'products', 'select=id,name,price,capacity,size,weight,description,image_url,sort&active=eq.true&order=sort.asc,name.asc');
    if (!rows || !rows.length) return null;
    return Object.fromEntries(rows.map(r => [r.id, { name: r.name, price: Number(r.price), capacity: r.capacity, size: r.size,
      weight: r.weight, description: r.description, image: r.image_url }]));
  } catch (err) { console.error(err); return null; }
}

export async function getOrder(env, txnid) {
  const rows = await dbSelect(env, 'orders', `select=*&txnid=eq.${encodeURIComponent(txnid)}&limit=1`);
  return rows && rows[0] ? rows[0] : null;
}
