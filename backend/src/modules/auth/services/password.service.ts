import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';

import * as argon2 from 'argon2';

@Injectable()
export class PasswordService {
  private dummyHashPromise?: Promise<string>;

  async hash(password: string): Promise<string> {
    return argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
  }

  async verify(password: string, passwordHash: string): Promise<boolean> {
    return argon2.verify(passwordHash, password);
  }

  async verifyDummy(password: string): Promise<void> {
    this.dummyHashPromise ??= this.hash(randomBytes(32).toString('hex'));

    const dummyHash = await this.dummyHashPromise;

    await this.verify(password, dummyHash);
  }
}
