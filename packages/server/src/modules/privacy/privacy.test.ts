import { describe, it, expect } from 'vitest';
import { classifyText, detectEntities, maxLevel } from './classify.js';
import {
  createDefaultPrivacyPolicy,
  fillPrivacyPolicy,
  mergePrivacyPolicy,
  validatePrivacyPolicy,
} from './policy.js';
import { hashPayload } from './audit.js';

// IDSD Privacy Slice 1: classification, policy defaults and validation.

describe('Privacy classification (shared regex engine)', () => {
  it('classifies ordinary text as L1 with no entities', () => {
    const result = classifyText('今天天气不错，会议改到下午三点');
    expect(result.level).toBe('L1');
    expect(result.taint).toEqual([]);
    expect(result.entity_counts).toEqual({});
  });

  it('detects a mainland phone number as L2', () => {
    const result = classifyText('请联系 13800138000');
    expect(result.level).toBe('L2');
    expect(result.taint).toContain('PHONE');
    expect(result.entity_counts).toEqual({ PHONE: 1 });
  });

  it('detects an email address as L2', () => {
    const result = classifyText('邮件发到 zhangsan@example.com');
    expect(result.level).toBe('L2');
    expect(result.taint).toContain('EMAIL');
    expect(result.entity_counts).toEqual({ EMAIL: 1 });
  });

  it('detects an 18-digit ID card as L3', () => {
    const result = classifyText('身份证 110101199003072316');
    expect(result.level).toBe('L3');
    expect(result.taint).toEqual(['ID_CARD']);
    expect(result.entity_counts).toEqual({ ID_CARD: 1 });
  });

  it('does not double-count phone-like digits inside an ID card', () => {
    const result = classifyText('110101199003072316');
    expect(result.entity_counts.ID_CARD).toBe(1);
    expect(result.entity_counts.PHONE).toBeUndefined();
  });

  it('detects a 19-digit bank card as L3 without misreading it as ID_CARD', () => {
    const result = classifyText('卡号 6222021234567890123');
    expect(result.level).toBe('L3');
    expect(result.taint).toEqual(['BANK_CARD']);
    expect(result.entity_counts).toEqual({ BANK_CARD: 1 });
  });

  it('detects an API key as L3', () => {
    const result = classifyText('token sk_abcdefghijklmnopqrstuvwx');
    expect(result.level).toBe('L3');
    expect(result.taint).toEqual(['API_KEY']);
    expect(result.entity_counts).toEqual({ API_KEY: 1 });
  });

  it('takes the highest level when multiple entities are present', () => {
    const result = classifyText('电话 13800138000 邮箱 zhangsan@example.com 身份证 110101199003072316');
    expect(result.level).toBe('L3');
    expect(result.taint).toEqual(expect.arrayContaining(['PHONE', 'EMAIL', 'ID_CARD']));
    expect(result.entity_counts).toEqual({ PHONE: 1, EMAIL: 1, ID_CARD: 1 });
  });

  it('counts two phone numbers', () => {
    const result = classifyText('13800138000 和 13900139000');
    expect(result.entity_counts).toEqual({ PHONE: 2 });
  });

  it('supports filtering by entity type', () => {
    const text = '电话 13800138000 邮箱 zhangsan@example.com';
    const result = classifyText(text, ['PHONE']);
    expect(result.taint).toEqual(['PHONE']);
    expect(result.entity_counts).toEqual({ PHONE: 1 });
  });

  it('returns spans without raw matched text', () => {
    const hits = detectEntities('13800138000');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toEqual({ type: 'PHONE', start: 0, end: 11 });
    expect('text' in hits[0]).toBe(false);
  });

  it('maxLevel picks the higher level', () => {
    expect(maxLevel('L1', 'L2')).toBe('L2');
    expect(maxLevel('L3', 'L1')).toBe('L3');
    expect(maxLevel('L2', 'L2')).toBe('L2');
  });
});

describe('Privacy policy defaults and merge', () => {
  it('default policy matches the documented values', () => {
    const policy = createDefaultPrivacyPolicy();
    expect(policy.version).toBe(1);
    expect(policy.default_level).toBe('L1');
    expect(policy.max_inbound_level).toBe('L1');
    expect(policy.outbound).toEqual({ auto_redact: false, entities: [], mode: 'placeholder' });
    expect(policy.logging).toEqual({
      store_content: true,
      store_metadata: true,
      retention_days: 30,
    });
    expect(policy.model_tier).toBe('normal');
    expect(policy.require_attestation).toBe(false);
    expect(policy.capability_levels).toEqual([]);
  });

  it('fillPrivacyPolicy deep-merges nested objects', () => {
    const filled = fillPrivacyPolicy({ outbound: { mode: 'hash' }, logging: { retention_days: 7 } });
    expect(filled.outbound).toEqual({ auto_redact: false, entities: [], mode: 'hash' });
    expect(filled.logging).toEqual({
      store_content: true,
      store_metadata: true,
      retention_days: 7,
    });
  });

  it('mergePrivacyPolicy merges a partial patch over a base policy', () => {
    const base = mergePrivacyPolicy(createDefaultPrivacyPolicy(), {
      default_level: 'L2',
      logging: { retention_days: 10 },
    });
    const merged = mergePrivacyPolicy(base, { max_inbound_level: 'L3' });
    expect(merged.default_level).toBe('L2');
    expect(merged.max_inbound_level).toBe('L3');
    expect(merged.logging.retention_days).toBe(10);
    expect(merged.logging.store_content).toBe(true);
  });

  it('validatePrivacyPolicy accepts a valid policy', () => {
    const policy = mergePrivacyPolicy(createDefaultPrivacyPolicy(), {
      capability_levels: [{ name: 'code', max_level: 'L3', min_trust: 0.8 }],
    });
    expect(validatePrivacyPolicy(policy, ['code', 'review'])).toBeNull();
  });

  it('validatePrivacyPolicy rejects bad values', () => {
    const base = createDefaultPrivacyPolicy();
    expect(validatePrivacyPolicy({ ...base, version: 2 }, ['code'])).toContain('version');
    expect(validatePrivacyPolicy({ ...base, default_level: 'L9' as never }, ['code'])).toContain(
      'default_level',
    );
    expect(
      validatePrivacyPolicy({ ...base, outbound: { ...base.outbound, mode: 'bad' as never } }, [
        'code',
      ]),
    ).toContain('outbound.mode');
    expect(
      validatePrivacyPolicy(
        { ...base, outbound: { ...base.outbound, entities: ['NOPE' as never] } },
        ['code'],
      ),
    ).toContain('outbound.entities');
    expect(
      validatePrivacyPolicy(
        {
          ...base,
          capability_levels: [{ name: 'unknown', max_level: 'L2', min_trust: 0.5 }],
        },
        ['code'],
      ),
    ).toContain('shared_capabilities');
    expect(
      validatePrivacyPolicy(
        {
          ...base,
          capability_levels: [{ name: 'code', max_level: 'L2', min_trust: 1.5 }],
        },
        ['code'],
      ),
    ).toContain('min_trust');
    expect(
      validatePrivacyPolicy(
        { ...base, logging: { ...base.logging, retention_days: '30' as never } },
        ['code'],
      ),
    ).toContain('retention_days');
  });
});

describe('Privacy payload hash', () => {
  it('returns a lowercase 64-character hex sha256 digest', () => {
    const hash = hashPayload('hello');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  });
});
