import Pusher from 'pusher-js';
import simpleRestProvider from 'ra-data-simple-rest';
import {
  Admin,
  Create,
  DataTable,
  Edit,
  fetchUtils,
  Layout,
  List,
  Menu,
  NumberField,
  NumberInput,
  Resource,
  SelectField,
  SelectInput,
  SimpleForm,
  TextInput,
  TopToolbar,
  ListButton,
  type AuthProvider,
  type LayoutProps,
} from 'react-admin';
import ReceiptIcon from '@mui/icons-material/Receipt';
import {
  addRealtimeMethods,
  getSocketId,
  LiveRecord,
  LiveRefresh,
  NewRecordsBadge,
  RecordLockGuard,
  RecordViewers,
} from '@hibira-io/react-admin';

// Demo sign-in: pick a user with ?user=aiko|lin|sam. Use your real authProvider.
const users: Record<string, { id: string; fullName: string }> = {
  aiko: { id: 'aiko', fullName: 'Aiko Tanaka' },
  lin: { id: 'lin', fullName: 'Lin Wei' },
  sam: { id: 'sam', fullName: 'Sam Carter' },
};
const user = users[new URLSearchParams(location.search).get('user') ?? 'aiko'] ?? users.aiko;

const pusher = new Pusher(import.meta.env.VITE_HIBIRA_KEY, {
  cluster: 'hkg',
  wsHost: import.meta.env.VITE_HIBIRA_HOST ?? 'ws.hibira.io',
  ...(import.meta.env.VITE_HIBIRA_PORT ? { wsPort: Number(import.meta.env.VITE_HIBIRA_PORT) } : {}),
  forceTLS: (import.meta.env.VITE_HIBIRA_TLS ?? '1') === '1',
  enabledTransports: ['ws', 'wss'],
  channelAuthorization: { endpoint: '/api/hibira/auth', transport: 'ajax', headers: { 'X-Demo-User': user.id } },
});

// Send this tab's socket id so the API can leave it out of its own events.
const httpClient = (url: string, options: fetchUtils.Options = {}) => {
  const headers = new Headers(options.headers ?? { Accept: 'application/json' });
  const socketId = getSocketId(pusher);
  if (socketId) headers.set('X-Socket-Id', socketId);
  return fetchUtils.fetchJson(url, { ...options, headers });
};

const dataProvider = addRealtimeMethods(simpleRestProvider('/api', httpClient), pusher, { channelPrefix: 'private-' });

const authProvider: AuthProvider = {
  login: async () => undefined,
  logout: async () => undefined,
  checkAuth: async () => undefined,
  checkError: async () => undefined,
  getIdentity: async () => user,
};

const statuses = [
  { id: 'pending', name: 'Pending' },
  { id: 'paid', name: 'Paid' },
  { id: 'shipped', name: 'Shipped' },
  { id: 'refunded', name: 'Refunded' },
];

const OrderList = () => (
  <List sort={{ field: 'id', order: 'DESC' }} filters={[<TextInput key="q" source="q" label="Search" alwaysOn />]}>
    <LiveRefresh />
    <DataTable>
      <DataTable.Col source="id" label="Order" />
      <DataTable.Col source="customer" />
      <DataTable.Col source="item" />
      <DataTable.Col source="status">
        <SelectField source="status" choices={statuses} />
      </DataTable.Col>
      <DataTable.Col source="total">
        <NumberField source="total" options={{ style: 'currency', currency: 'USD' }} />
      </DataTable.Col>
    </DataTable>
  </List>
);

const EditActions = () => (
  <TopToolbar sx={{ alignItems: 'center', gap: 2 }}>
    <RecordViewers />
    <ListButton />
  </TopToolbar>
);

const OrderEdit = () => (
  <Edit actions={<EditActions />} mutationMode="pessimistic">
    <LiveRecord />
    <RecordLockGuard>
      <SimpleForm>
        <TextInput source="customer" />
        <TextInput source="item" />
        <SelectInput source="status" choices={statuses} />
        <NumberInput source="total" />
      </SimpleForm>
    </RecordLockGuard>
  </Edit>
);

const OrderCreate = () => (
  <Create redirect="list">
    <SimpleForm>
      <TextInput source="customer" />
      <TextInput source="item" />
      <SelectInput source="status" choices={statuses} defaultValue="pending" />
      <NumberInput source="total" />
    </SimpleForm>
  </Create>
);

const AppMenu = () => (
  <Menu>
    <Menu.Item
      to="/orders"
      leftIcon={<ReceiptIcon />}
      primaryText={
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
          Orders <NewRecordsBadge resource="orders" />
        </span>
      }
    />
  </Menu>
);

const AppLayout = ({ children }: LayoutProps) => <Layout menu={AppMenu}>{children}</Layout>;

export const App = () => (
  <Admin dataProvider={dataProvider} authProvider={authProvider} layout={AppLayout} title="Orders">
    <Resource name="orders" list={OrderList} edit={OrderEdit} create={OrderCreate} recordRepresentation="customer" />
  </Admin>
);
