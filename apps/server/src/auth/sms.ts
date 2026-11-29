import { config } from '../config';
import { maskPhone } from './phone';

export interface SendResult {
  ok: boolean;
  /** Only set when the fixed development code is in use, so the UI can show a hint. */
  devMode: boolean;
}

/** Sends a sign-in code. Real SMS (e.g. Twilio) will plug in here later. */
export async function sendCode(phone: string, code: string): Promise<SendResult> {
  if (config.devCode) {
    console.log(`[auth] dev sign-in code for ${maskPhone(phone)} is ${config.devCode}`);
    return { ok: true, devMode: true };
  }
  console.error(`[auth] no SMS provider configured — cannot send code to ${maskPhone(phone)}`);
  void code;
  return { ok: false, devMode: false };
}
