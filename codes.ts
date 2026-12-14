import { randomBytes } from 'node:crypto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 символа без похожих 0/O и 1/I
// 64 бита случайности: код нельзя угадать перебором. Формат XXXXXX-XXXXXXX.
export const newCode = () => {
  let n = BigInt(`0x${randomBytes(8).toString('hex')}`);
  let c = '';
  for (let i = 0; i < 13; i++) { c = CODE_ALPHABET[Number(n & 31n)] + c; n >>= 5n; }
  return `${c.slice(0, 6)}-${c.slice(6)}`;
};
export const NEW_CODE_RE = /^[A-HJ-NP-Z2-9]{6}-[A-HJ-NP-Z2-9]{7}$/;
