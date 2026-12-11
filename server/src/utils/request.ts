import { IncomingHttpHeaders } from 'node:http';
import { UAParser } from 'ua-parser-js';
import { ImmichQuery } from 'src/enum.js';

export const fromChecksum = (checksum: string): Buffer => {
  return Buffer.from(checksum, checksum.length === 28 ? 'base64' : 'hex');
};

export const fromMaybeArray = <T>(param: T | T[]) => (Array.isArray(param) ? param[0] : param);

export const getAppVersionFromUA = (ua: string) =>
  ua.match(/^immich-(?:android|ios|unknown)\/(?<appVersion>.+)$/)?.groups?.appVersion ??
  // legacy format
  ua.match(/^Immich_(?:Android|iOS|Unknown)_(?<appVersion>.+)$/)?.groups?.appVersion ??
  null;

export const getUserAgentDetails = (headers: IncomingHttpHeaders) => {
  const userAgent = UAParser(headers['user-agent']);
  const appVersion = getAppVersionFromUA(headers['user-agent'] ?? '');

  return {
    deviceType: userAgent.browser.name || userAgent.device.type || (headers['devicemodel'] as string) || '',
    deviceOS: userAgent.os.name || (headers['devicetype'] as string) || '',
    appVersion,
  };
};

export const REDACTED = '********';

const SENSITIVE_QUERY_PARAMS = [...Object.values(ImmichQuery), 'code'];
const sensitiveQueryParamRegex = new RegExp(`([?&](?:${SENSITIVE_QUERY_PARAMS.join('|')})=)[^&#]*`, 'g');

export const redactUrl = (url: string) =>
  url.replaceAll(sensitiveQueryParamRegex, (_, prefix: string) => prefix + REDACTED);

const SENSITIVE_KEYS = ['password', 'pincode', 'secret', 'token', 'verifier', 'licensekey', 'activationkey'];

export const isSensitiveKey = (key: string) => SENSITIVE_KEYS.some((item) => key.toLowerCase().includes(item));
