import { randomInt } from 'node:crypto';

/** No 0 and O, or 1, I and L: people read these out over the phone. */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const four = () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('');

/** For a client's link. Kept as it is, because staff have to be able to tell the client what it is. */
export const newPassword = () => `${four()}-${four()}`;

const plain = (password: string) => password.toUpperCase().replace(/[^A-Z\d]/g, '');
/** However it was typed: small letters, a space or no dash are all fine. */
export const samePassword = (one: string, other: string) => plain(one) === plain(other);
