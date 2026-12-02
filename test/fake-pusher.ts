// A minimal in-memory stand-in for the pusher-js client, with presence members.
type Fn = (data?: any) => void;

export class FakeMembers {
  map = new Map<string, any>();
  me: { id: string; info?: any } | null = null;
  each(fn: (m: { id: string; info?: any }) => void) {
    for (const [id, info] of this.map) fn({ id, info });
  }
  get count() {
    return this.map.size;
  }
}

export class FakeChannel {
  subscribed = false;
  handlers = new Map<string, Set<Fn>>();
  triggered: { event: string; data: unknown }[] = [];
  members?: FakeMembers;
  constructor(public name: string) {
    if (name.startsWith('presence-')) this.members = new FakeMembers();
  }
  bind(event: string, fn: Fn) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(fn);
    return this;
  }
  unbind(event?: string, fn?: Fn) {
    if (event && fn) this.handlers.get(event)?.delete(fn);
    return this;
  }
  emit(event: string, data?: unknown) {
    for (const fn of [...(this.handlers.get(event) ?? [])]) fn(data);
  }
  listeners(event: string) {
    return this.handlers.get(event)?.size ?? 0;
  }
  trigger(event: string, data: unknown) {
    if (!this.subscribed) throw new Error('not subscribed');
    this.triggered.push({ event, data });
    return true;
  }
  succeed() {
    this.subscribed = true;
    this.emit('pusher:subscription_succeeded', this.members);
  }
  join(me: { id: string; info?: any }, others: { id: string; info?: any }[] = []) {
    const members = this.members!;
    members.me = me;
    members.map.set(me.id, me.info);
    for (const other of others) members.map.set(other.id, other.info);
    this.succeed();
  }
  addMember(member: { id: string; info?: any }) {
    this.members!.map.set(member.id, member.info);
    this.emit('pusher:member_added', member);
  }
  removeMember(id: string) {
    const info = this.members!.map.get(id);
    this.members!.map.delete(id);
    this.emit('pusher:member_removed', { id, info });
  }
}

export class FakePusher {
  channels = new Map<string, FakeChannel>();
  subscribes: string[] = [];
  unsubscribes: string[] = [];
  connection = { socket_id: '123.456' };
  subscribe(name: string) {
    this.subscribes.push(name);
    let ch = this.channels.get(name);
    if (!ch) this.channels.set(name, (ch = new FakeChannel(name)));
    return ch;
  }
  unsubscribe(name: string) {
    this.unsubscribes.push(name);
    this.channels.delete(name);
  }
  channel(name: string) {
    return this.channels.get(name);
  }
}
