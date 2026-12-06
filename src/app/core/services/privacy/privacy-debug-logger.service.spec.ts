import { describe, expect, it } from 'vitest';
import { PrivacyDebugLoggerService } from './privacy-debug-logger.service';

describe('PrivacyDebugLoggerService — sensitive diagnostics', () => {
  const service = new PrivacyDebugLoggerService();

  it('omite credenciais, URLs assinadas e conteúdo privado em objetos aninhados', () => {
    const result = service.sanitize({
      count: 4,
      downloadUrl: 'https://media.example.test/private-short-id?token=secret-url',
      nested: {
        access_token: 'secret-short', authorization: 'Bearer secret-bearer',
        password: 'secret-password', apiKey: 'secret-key',
        message: 'secret-conversation', sexualPreferences: ['secret-preference'],
        location: { lat: 1, lng: 2 },
      },
      error: new Error('secret-error'),
    });
    expect(result).toMatchObject({
      count: 4, downloadUrl: '[redacted-url]',
      nested: {
        access_token: '[redacted]', authorization: '[redacted]',
        password: '[redacted]', apiKey: '[redacted]', message: '[redacted]',
        sexualPreferences: '[redacted]', location: '[redacted]',
      },
      error: { name: 'Error', message: '[redacted]' },
    });
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('omite credenciais curtas em texto e parâmetros de navegação', () => {
    const result = service.maskSensitiveString(
      '/chat?redirectTo=secret-route token=secret-short Bearer secret-bearer aaa.bbb.ccc'
    );
    expect(result).not.toContain('secret');
    expect(result).not.toContain('aaa.bbb.ccc');
  });
});
