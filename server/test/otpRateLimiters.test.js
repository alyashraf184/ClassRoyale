import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { after, test } from 'node:test';
import {
  otpRequestAccountLimiter,
  otpRequestIpLimiter,
} from '../src/middleware/otpRateLimiters.js';

const servers = [];

async function startLimiterServer(...limiters) {
  const app = express();
  app.use(express.json());
  app.post('/otp', ...limiters, (_request, response) => response.sendStatus(204));
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}/otp`;
}

async function requestOtp(url, email) {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
}

after(async () => {
  await Promise.all(servers.map((server) => new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  })));
});

test('OTP request limits are isolated by normalized account email', async () => {
  const url = await startLimiterServer(otpRequestAccountLimiter);

  for (const email of [
    'one@student.guc.edu.eg',
    'two@student.guc.edu.eg',
    'three@student.guc.edu.eg',
    'four@student.guc.edu.eg',
  ]) {
    assert.equal((await requestOtp(url, email)).status, 204);
  }

  assert.equal((await requestOtp(url, 'ONE@student.guc.edu.eg')).status, 204);
  assert.equal((await requestOtp(url, 'one@student.guc.edu.eg')).status, 204);
  const fourthRequest = await requestOtp(url, 'one@student.guc.edu.eg');
  assert.equal(fourthRequest.status, 429);
  assert.deepEqual(await fourthRequest.json(), {
    error: 'Too many code requests for this account. Please try again later.',
  });
});

test('a higher network limit still caps bulk OTP requests across accounts', async () => {
  const url = await startLimiterServer(otpRequestIpLimiter);

  for (let index = 1; index <= 20; index += 1) {
    assert.equal(
      (await requestOtp(url, `student${index}@student.guc.edu.eg`)).status,
      204,
    );
  }

  assert.equal(
    (await requestOtp(url, 'student21@student.guc.edu.eg')).status,
    429,
  );
});
