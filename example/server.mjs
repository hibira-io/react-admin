// A tiny REST API for the example, in the shape ra-data-simple-rest expects.
// After every change it publishes a live event, so every open admin tab
// refreshes. It also signs private and presence channels.
import http from 'node:http';
import Pusher from 'pusher';
import { authorizeChannel, publishResourceEvent } from '@hibira-io/react-admin/server';

const env = process.env;
const pusher = new Pusher({
  appId: env.HIBIRA_APP_ID,
  key: env.HIBIRA_KEY,
  secret: env.HIBIRA_SECRET,
  host: env.HIBIRA_HOST ?? 'ws.hibira.io',
  ...(env.HIBIRA_PORT ? { port: env.HIBIRA_PORT } : {}),
  useTLS: (env.HIBIRA_TLS ?? '1') === '1',
});
const live = { channelPrefix: 'private-' };

// Demo staff. In your app, read the signed-in user from your session instead.
const users = {
  aiko: { id: 'aiko', fullName: 'Aiko Tanaka' },
  lin: { id: 'lin', fullName: 'Lin Wei' },
  sam: { id: 'sam', fullName: 'Sam Carter' },
};

let nextId = 1009;
const orders = [
  { id: 1001, customer: 'Emma Schulz', item: 'Trail running shoes', status: 'pending', total: 129 },
  { id: 1002, customer: 'Lucas Martin', item: 'Rain jacket', status: 'paid', total: 189 },
  { id: 1003, customer: 'Sofia Rossi', item: 'Camping stove', status: 'shipped', total: 74 },
  { id: 1004, customer: 'Noah Johnson', item: 'Headlamp', status: 'pending', total: 39 },
  { id: 1005, customer: 'Mia Novak', item: '2-person tent', status: 'paid', total: 349 },
  { id: 1006, customer: 'Liam Murphy', item: 'Hiking poles', status: 'shipped', total: 59 },
  { id: 1007, customer: 'Chloé Dubois', item: 'Sleeping bag', status: 'pending', total: 210 },
  { id: 1008, customer: 'Mateo García', item: 'Water filter', status: 'refunded', total: 45 },
];

const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};
const readBody = async (req) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return raw;
};
const publish = (type, id, socketId) =>
  publishResourceEvent(pusher, { resource: 'orders', type, ids: [id] }, { ...live, socketId }).catch((e) => console.error(e));

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const [, api, resource, id] = url.pathname.split('/');
    const socketId = req.headers['x-socket-id'] || undefined;
    if (api !== 'api') return json(res, 404, { error: 'not found' });

    if (resource === 'hibira' && id === 'auth' && req.method === 'POST') {
      const user = users[req.headers['x-demo-user']];
      if (!user) return json(res, 403, { error: 'sign in first' });
      const form = new URLSearchParams(await readBody(req));
      return json(res, 200, authorizeChannel(pusher, form.get('socket_id'), form.get('channel_name'), user));
    }
    if (resource !== 'orders') return json(res, 404, { error: 'not found' });

    if (req.method === 'GET' && !id) {
      const filter = JSON.parse(url.searchParams.get('filter') ?? '{}');
      const [field, order] = JSON.parse(url.searchParams.get('sort') ?? '["id","ASC"]');
      const [start, end] = JSON.parse(url.searchParams.get('range') ?? '[0,99]');
      let rows = orders.filter((o) =>
        Object.entries(filter).every(([k, v]) =>
          k === 'q'
            ? `${o.customer} ${o.item}`.toLowerCase().includes(String(v).toLowerCase())
            : Array.isArray(v)
              ? v.map(String).includes(String(o[k]))
              : String(o[k]) === String(v),
        ),
      );
      rows = [...rows].sort((a, b) => (a[field] > b[field] ? 1 : a[field] < b[field] ? -1 : 0) * (order === 'DESC' ? -1 : 1));
      const page = rows.slice(start, end + 1);
      return json(res, 200, page, {
        'content-range': `orders ${start}-${start + page.length - 1}/${rows.length}`,
        'access-control-expose-headers': 'content-range',
      });
    }
    const order = orders.find((o) => String(o.id) === id);
    if (req.method === 'GET') return order ? json(res, 200, order) : json(res, 404, {});
    if (req.method === 'POST' && !id) {
      const created = { ...JSON.parse(await readBody(req)), id: nextId++ };
      orders.unshift(created);
      await publish('created', created.id, socketId);
      return json(res, 201, created);
    }
    if (!order) return json(res, 404, {});
    if (req.method === 'PUT') {
      Object.assign(order, JSON.parse(await readBody(req)), { id: order.id });
      await publish('updated', order.id, socketId);
      return json(res, 200, order);
    }
    if (req.method === 'DELETE') {
      orders.splice(orders.indexOf(order), 1);
      await publish('deleted', order.id, socketId);
      return json(res, 200, order);
    }
    json(res, 405, {});
  })
  .listen(3001, '127.0.0.1', () => console.log('API on http://127.0.0.1:3001'));
