import { describe, expect, it } from 'vitest';
import { explainDeliveryError } from '../../src/domain/policies/alert-delivery-error.policy.ts';
import { DELIVERY_ERROR_TEXT } from '../../src/domain/constants/delivery-errors.ts';

const refused = (status: number, description = ''): string =>
  `Telegram refused the message (HTTP ${status}${description ? `: ${description}` : ''})`;

describe('explainDeliveryError, Telegram', () => {
  it.each([
    [refused(400, 'Bad Request: chat not found'), DELIVERY_ERROR_TEXT.CHAT_NOT_FOUND],
    [refused(403, 'Forbidden: bot was blocked by the user'), DELIVERY_ERROR_TEXT.BOT_REMOVED],
    [
      refused(403, 'Forbidden: bot is not a member of the group chat'),
      DELIVERY_ERROR_TEXT.BOT_REMOVED,
    ],
    [
      refused(403, 'Forbidden: bot was kicked from the supergroup chat'),
      DELIVERY_ERROR_TEXT.BOT_REMOVED,
    ],
    [
      refused(400, 'Bad Request: not enough rights to send text messages to the chat'),
      DELIVERY_ERROR_TEXT.CANNOT_POST,
    ],
    [
      refused(400, 'Bad Request: have no rights to send a message'),
      DELIVERY_ERROR_TEXT.CANNOT_POST,
    ],
    [
      refused(400, 'Bad Request: group chat was upgraded to a supergroup chat'),
      DELIVERY_ERROR_TEXT.GROUP_UPGRADED,
    ],
    [refused(401, 'Unauthorized'), DELIVERY_ERROR_TEXT.TOKEN_REJECTED],
    [refused(404, 'Not Found'), DELIVERY_ERROR_TEXT.TOKEN_REJECTED],
    [refused(429, 'Too Many Requests: retry after 5'), DELIVERY_ERROR_TEXT.RATE_LIMITED],
    [refused(502), DELIVERY_ERROR_TEXT.TELEGRAM_UNAVAILABLE],
    [
      'Telegram could not be reached. Check that the server can connect to api.telegram.org',
      DELIVERY_ERROR_TEXT.UNREACHABLE,
    ],
    ['Telegram did not answer within 10 seconds', DELIVERY_ERROR_TEXT.UNREACHABLE],
  ])('reads %s', (raw, expected) => {
    expect(explainDeliveryError('telegram', raw)).toEqual(expected);
  });

  it('prefers the description over the status', () => {
    // A 400 about a missing chat is not a token problem.
    expect(
      explainDeliveryError('telegram', refused(400, 'Bad Request: chat not found'))?.cause,
    ).toBe('Chat not found');
  });

  it('matches in any letter case', () => {
    expect(
      explainDeliveryError('telegram', refused(400, 'BAD REQUEST: CHAT NOT FOUND'))?.cause,
    ).toBe('Chat not found');
  });

  it('gives nothing for an error it does not know', () => {
    expect(explainDeliveryError('telegram', refused(400, 'Bad Request: something new'))).toBeNull();
    expect(explainDeliveryError('telegram', 'The channel was turned off')).toBeNull();
  });

  it('gives nothing without an error, or for email', () => {
    expect(explainDeliveryError('telegram', null)).toBeNull();
    expect(explainDeliveryError('email', 'could not be delivered')).toBeNull();
  });

  it('gives every cause a hint', () => {
    for (const text of Object.values(DELIVERY_ERROR_TEXT)) {
      expect(text.cause.length).toBeGreaterThan(0);
      expect(text.hint.length).toBeGreaterThan(0);
    }
  });
});
