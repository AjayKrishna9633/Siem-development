// Same rule on the same agent, within a sliding window of the alert's first..last seen span.

export interface IAlertSpan {
  firstSeen: Date;
  lastSeen: Date;
}

export interface IGroupableEvent {
  eventTime: Date;
}

export interface IGroupingResult<E extends IGroupableEvent> {
  joined: E[];
  created: E[][];
}

export const windowMs = (minutes: number): number => minutes * 60_000;

export const isWithinWindow = (span: IAlertSpan, eventTime: Date, window: number): boolean => {
  const t = eventTime.getTime();
  return t >= span.firstSeen.getTime() - window && t <= span.lastSeen.getTime() + window;
};

export const extendSpan = (span: IAlertSpan, eventTime: Date): IAlertSpan => ({
  firstSeen: eventTime < span.firstSeen ? eventTime : span.firstSeen,
  lastSeen: eventTime > span.lastSeen ? eventTime : span.lastSeen,
});

// In time order, each event joins the open alert, else a new group whose window covers it.
export const groupEvents = <E extends IGroupableEvent>(
  events: readonly E[],
  open: IAlertSpan | null,
  window: number,
): IGroupingResult<E> => {
  const sorted = [...events].sort((a, b) => a.eventTime.getTime() - b.eventTime.getTime());
  let openSpan = open;
  const joined: E[] = [];
  const created: { span: IAlertSpan; events: E[] }[] = [];

  for (const event of sorted) {
    if (openSpan && isWithinWindow(openSpan, event.eventTime, window)) {
      openSpan = extendSpan(openSpan, event.eventTime);
      joined.push(event);
      continue;
    }
    const group = created.find((g) => isWithinWindow(g.span, event.eventTime, window));
    if (group) {
      group.span = extendSpan(group.span, event.eventTime);
      group.events.push(event);
    } else {
      created.push({
        span: { firstSeen: event.eventTime, lastSeen: event.eventTime },
        events: [event],
      });
    }
  }
  return { joined, created: created.map((g) => g.events) };
};
