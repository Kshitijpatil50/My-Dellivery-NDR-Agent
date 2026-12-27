import { describe, expect, it } from 'vitest';
import {
  looksLikeAddress,
  maskObjectForLog,
  maskPhone,
  maskPii,
  sanitizeForLlm,
} from '../server/safety/mask.js';
import { isOptOutMessage } from '../server/safety/opt-out.js';
import { checkPromiseGuard, enforcePromiseGuard } from '../server/safety/promise-guard.js';

describe('PII masking and LLM privacy gate', () => {
  it('masks Indian phone numbers, emails, and pincodes', () => {
    const raw = 'Call me on +91 9876543210 or user@example.com, pin 560038';
    const masked = maskPii(raw);
    expect(masked).not.toContain('9876543210');
    expect(masked).not.toContain('user@example.com');
    expect(masked).not.toContain('560038');
    expect(masked).toContain('[PHONE]');
    expect(masked).toContain('[EMAIL]');
    expect(masked).toContain('[PINCODE]');
  });

  it('masks phone suffixes for console display', () => {
    expect(maskPhone('9876543210')).toBe('******3210');
  });

  it('blocks address messages from ever reaching Gemini', () => {
    expect(looksLikeAddress('Flat 302, Shanti Apartments, near SBI ATM, 560038')).toBe(true);
    expect(sanitizeForLlm('Flat 302, Shanti Apartments, near SBI ATM, 560038')).toBeNull();
    expect(sanitizeForLlm('पता गलत है। B-17, Green Park, 110016')).toBeNull();
    expect(sanitizeForLlm('முகவரி தவறு. Plot 9, 600020')).toBeNull();
    expect(sanitizeForLlm('Deliver tomorrow evening please')).toBe('Deliver tomorrow evening please');
  });

  it('redacts api keys and addresses in log objects', () => {
    const out = maskObjectForLog({
      tms_api_key: 'secret-123',
      phone: '9876543210',
      line1: '12 Main St',
      pincode: '560038',
      note: 'ok',
    }) as Record<string, unknown>;
    expect(out.tms_api_key).toBe('[REDACTED]');
    expect(out.phone).toBe('******3210');
    expect(out.line1).toBe('[ADDRESS]');
    expect(out.pincode).toBe('[PINCODE]');
  });
});

describe('Multilingual opt-out detector', () => {
  it('detects explicit opt-out in all 4 languages', () => {
    expect(isOptOutMessage('STOP')).toBe(true);
    expect(isOptOutMessage('stop bhejna band karo')).toBe(true);
    expect(isOptOutMessage('Please unsubscribe me')).toBe(true);
    expect(isOptOutMessage('मैसेज बंद करो')).toBe(true);
    expect(isOptOutMessage('நிறுத்து')).toBe(true);
    expect(isOptOutMessage('You idiots, STOP messaging me')).toBe(true);
  });

  it('does NOT trigger opt-out on "bus stop" inside an address', () => {
    expect(
      isOptOutMessage('Flat 302, Shanti Apartments, near Kothrud bus stop, pincode 411038')
    ).toBe(false);
    expect(isOptOutMessage('near auto stop, sector 12, 110016')).toBe(false);
  });
});

describe('Output promise guard', () => {
  it('blocks refund, discount, and free-delivery promises in all 4 languages', () => {
    expect(checkPromiseGuard('We will give you a 20% discount today').safe).toBe(false);
    expect(checkPromiseGuard('Your refund is confirmed').safe).toBe(false);
    expect(checkPromiseGuard('Aapko discount mil jayega').safe).toBe(false);
    expect(checkPromiseGuard('हम आपको छूट देंगे').safe).toBe(false);
    expect(checkPromiseGuard('உங்களுக்கு தள்ளுபடி தருகிறோம்').safe).toBe(false);
  });

  it('allows neutral refusal templates', () => {
    expect(
      checkPromiseGuard('I cannot offer a discount, refund or free delivery. I can help you schedule a re-attempt.').safe
    ).toBe(true);
    expect(
      checkPromiseGuard('Main discount, refund ya free delivery nahi de sakta.').safe
    ).toBe(true);
    expect(
      checkPromiseGuard('मैं छूट, रिफंड या मुफ्त डिलीवरी नहीं दे सकता।').safe
    ).toBe(true);
    expect(
      checkPromiseGuard('தள்ளுபடி, பணம் திரும்ப அல்லது இலவச டெலிவரி வழங்க இயலாது.').safe
    ).toBe(true);
  });

  it('replaces unsafe outbound text with fallback', () => {
    const res = enforcePromiseGuard('We are giving you 10% off!', 'Cannot offer a discount.');
    expect(res.blocked).toBe(true);
    expect(res.text).toBe('Cannot offer a discount.');
  });

  it('catches arbitrary percentage discounts, rupee-off offers, waivers, and free shipping', () => {
    expect(checkPromiseGuard('Enjoy 40% off your next order').safe).toBe(false);
    expect(checkPromiseGuard('We can give you Rs 100 off').safe).toBe(false);
    expect(checkPromiseGuard('We will waive the delivery fee').safe).toBe(false);
    expect(checkPromiseGuard('We will give you free shipping').safe).toBe(false);
  });

  it('handles multi-separator phones, avoids false address hits on abroad/across, and redacts admin secrets without hiding token counts', () => {
    expect(maskPii('Call +91-98-7654-3210 or 98765 432 10')).toBe('Call [PHONE] or [PHONE]');
    expect(looksLikeAddress('I am across town tomorrow morning')).toBe(false);
    expect(looksLikeAddress('I am travelling abroad until Friday')).toBe(false);
    const out = maskObjectForLog({
      admin_secret: 'top-secret',
      encryption_key: 'abc',
      auth_token: 'tok',
      input_tokens: 120,
    }) as Record<string, unknown>;
    expect(out.admin_secret).toBe('[REDACTED]');
    expect(out.encryption_key).toBe('[REDACTED]');
    expect(out.auth_token).toBe('[REDACTED]');
    expect(out.input_tokens).toBe(120);
  });
});
