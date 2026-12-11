import { brandLocale, substituteBrand, type BrandOverlay } from '#lib/fork/i18n-brand/i18n-brand.ts';

const overlay = (overrides: BrandOverlay['overrides'] = {}): BrandOverlay => ({
  brand: 'Allamiro Photos',
  token: 'Immich',
  keys: ['welcome_to_immich', 'immich_logo'],
  keepUpstreamKeys: ['admin.backups_hide_reminder_description'],
  suffixSeparators: { de: ['-'], et: ["'"] },
  overrides,
});

describe('i18n brand overlay', () => {
  describe(substituteBrand.name, () => {
    it.each([
      ['Welcome to Immich', 'Welcome to Allamiro Photos'],
      ['Immich uses notifications.', 'Allamiro Photos uses notifications.'],
      ['Willkommen bei Immich!', 'Willkommen bei Allamiro Photos!'],
      ['Immichにようこそ', 'Allamiro Photosにようこそ'],
      ['Immich에 오신 것을 환영합니다', 'Allamiro Photos에 오신 것을 환영합니다'],
      ['欢迎使用 Immich', '欢迎使用 Allamiro Photos'],
      ['مرحباً بك في Immich', 'مرحباً بك في Allamiro Photos'],
      ['ברוכים הבאים ל-Immich', 'ברוכים הבאים ל-Allamiro Photos'],
      ['Restart Immich (Immich) and Immich', 'Restart Allamiro Photos (Allamiro Photos) and Allamiro Photos'],
    ])('replaces the bare name in %j', (value, expected) => {
      expect(substituteBrand(value, overlay(), 'en')).toBe(expected);
    });

    it.each([
      ['an inflected form', 'Vítejte v Immichi'],
      ['a hyphenated suffix', 'Auf dem Immich-Server'],
      ['an apostrophe suffix', "Immich'e hoş geldiniz"],
      ['a colon suffix', 'Poistetaan Immich:stä'],
      ['a lower case name', 'Witamy w immich'],
      ['a transliteration', 'ইমিচ লোগো'],
      ['a value without the name', 'Welcome'],
      ['a link', 'Read Immich docs at docs.immich.app'],
    ])('refuses %s', (_, value) => {
      expect(substituteBrand(value, overlay(), 'en')).toBeUndefined();
    });

    it.each([
      ['de', 'Auf dem Immich-Server', 'Auf dem Allamiro Photos-Server'],
      ['et', "Tere tulemast Immich'isse", "Tere tulemast Allamiro Photos'isse"],
    ])('keeps the suffix after a separator that %s attaches to any name', (locale, value, expected) => {
      expect(substituteBrand(value, overlay(), locale)).toBe(expected);
    });

    it.each([
      ['de', "Immich'e hoş geldiniz"],
      ['et', 'Auf dem Immich-Server'],
      ['tr', "Immich'e hoş geldiniz"],
    ])('still refuses other suffixes in %s', (locale, value) => {
      expect(substituteBrand(value, overlay(), locale)).toBeUndefined();
    });
  });

  describe(brandLocale.name, () => {
    it('derives the branded value from the current upstream value', () => {
      const { messages, errors } = brandLocale(
        'de',
        { welcome_to_immich: 'Willkommen bei Immich', immich_logo: 'Logo von Immich', buy: 'Immich kaufen' },
        overlay(),
      );

      expect(errors).toEqual([]);
      expect(messages).toEqual({
        welcome_to_immich: 'Willkommen bei Allamiro Photos',
        immich_logo: 'Logo von Allamiro Photos',
        buy: 'Immich kaufen',
      });
    });

    it('follows upstream when it rewords a string', () => {
      const { messages } = brandLocale('en', { welcome_to_immich: 'Hello, Immich', immich_logo: 'Logo' }, overlay());

      expect(messages.welcome_to_immich).toBe('Hello, Allamiro Photos');
    });

    it('does not change the messages it was given', () => {
      const upstream = { welcome_to_immich: 'Welcome to Immich', immich_logo: 'Immich Logo' };

      brandLocale('en', upstream, overlay());

      expect(upstream.welcome_to_immich).toBe('Welcome to Immich');
    });

    it('asks for an override when the name cannot be replaced', () => {
      const { messages, errors } = brandLocale(
        'cs',
        { welcome_to_immich: 'Vítejte v Immichi', immich_logo: 'Logo Immich' },
        overlay(),
      );

      expect(errors).toEqual([expect.stringContaining('cs/welcome_to_immich')]);
      expect(errors[0]).toContain('Vítejte v Immichi');
      expect(messages.welcome_to_immich).toBe('Vítejte v Immichi');
    });

    it('uses an override written for the current upstream value', () => {
      const { messages, errors } = brandLocale(
        'cs',
        { welcome_to_immich: 'Vítejte v Immichi', immich_logo: 'Logo Immich' },
        overlay({
          cs: { welcome_to_immich: { upstream: 'Vítejte v Immichi', value: 'Vítejte v Allamiro Photos' } },
        }),
      );

      expect(errors).toEqual([]);
      expect(messages.welcome_to_immich).toBe('Vítejte v Allamiro Photos');
      expect(messages.immich_logo).toBe('Logo Allamiro Photos');
    });

    it('fails when upstream changed the value an override was written for', () => {
      const { messages, errors } = brandLocale(
        'cs',
        { welcome_to_immich: 'Vítej v Immichi', immich_logo: 'Logo Immich' },
        overlay({
          cs: { welcome_to_immich: { upstream: 'Vítejte v Immichi', value: 'Vítejte v Allamiro Photos' } },
        }),
      );

      expect(errors).toEqual([expect.stringContaining('cs/welcome_to_immich')]);
      expect(errors[0]).toContain('Vítej v Immichi');
      expect(messages.welcome_to_immich).toBe('Vítej v Immichi');
    });

    it('fails when an override does not name the brand', () => {
      const { errors } = brandLocale(
        'cs',
        { welcome_to_immich: 'Vítejte v Immichi', immich_logo: 'Logo Immich' },
        overlay({ cs: { welcome_to_immich: { upstream: 'Vítejte v Immichi', value: 'Vítejte' } } }),
      );

      expect(errors).toEqual([expect.stringContaining('cs/welcome_to_immich')]);
    });

    it('fails when an override still names the token', () => {
      const { errors } = brandLocale(
        'cs',
        { welcome_to_immich: 'Vítejte v Immichi', immich_logo: 'Logo Immich' },
        overlay({
          cs: { welcome_to_immich: { upstream: 'Vítejte v Immichi', value: 'Vítejte v Allamiro Photos (Immichi)' } },
        }),
      );

      expect(errors).toEqual([expect.stringContaining('cs/welcome_to_immich')]);
    });

    it('accepts an override that keeps a translation which does not name the product', () => {
      const { messages, errors } = brandLocale(
        'be',
        { welcome_to_immich: 'Вітаем', immich_logo: 'Лагатып Immich' },
        overlay({ be: { welcome_to_immich: { upstream: 'Вітаем', value: 'Вітаем' } } }),
      );

      expect(errors).toEqual([]);
      expect(messages.welcome_to_immich).toBe('Вітаем');
    });

    it('fails loudly when upstream deletes or renames a key', () => {
      const { errors } = brandLocale('en', { welcome_to_immich: 'Welcome to Immich' }, overlay());

      expect(errors).toEqual([expect.stringContaining('immich_logo')]);
      expect(errors[0]).toContain('no longer exists');
    });

    it('lets a translation without the key fall back to English', () => {
      const { messages, errors } = brandLocale('de', { welcome_to_immich: 'Willkommen bei Immich' }, overlay());

      expect(errors).toEqual([]);
      expect(messages).toEqual({ welcome_to_immich: 'Willkommen bei Allamiro Photos' });
    });

    it('fails when a translation lost the key of an override', () => {
      const { errors } = brandLocale(
        'cs',
        { immich_logo: 'Logo Immich' },
        overlay({
          cs: { welcome_to_immich: { upstream: 'Vítejte v Immichi', value: 'Vítejte v Allamiro Photos' } },
        }),
      );

      expect(errors).toEqual([expect.stringContaining('cs/welcome_to_immich')]);
    });

    it('fails when a key that must keep upstream text is added to the overlay', () => {
      const { errors } = brandLocale(
        'en',
        { welcome_to_immich: 'Welcome to Immich', immich_logo: 'Immich Logo', backups: 'Backups of Immich' },
        { ...overlay(), keys: ['welcome_to_immich', 'immich_logo', 'backups'], keepUpstreamKeys: ['backups'] },
      );

      expect(errors).toEqual([expect.stringContaining('backups: is listed in keepUpstreamKeys')]);
    });

    it('fails for an override of a key that is not in the overlay', () => {
      const { errors } = brandLocale(
        'cs',
        { welcome_to_immich: 'Vítejte v Immich', immich_logo: 'Logo Immich', buy: 'Koupit Immich' },
        overlay({ cs: { buy: { upstream: 'Koupit Immich', value: 'Koupit Allamiro Photos' } } }),
      );

      expect(errors).toEqual([expect.stringContaining('cs/buy')]);
    });
  });

  describe('the web build', () => {
    it.each([
      ['en', 'Welcome to Allamiro Photos'],
      ['de', 'Willkommen bei Allamiro Photos'],
      ['ja', 'Allamiro Photosにようこそ'],
    ])('brands the %s messages it loads', async (locale, expected) => {
      const { default: messages } = (await import(`#i18n/${locale}.json`)) as { default: Record<string, string> };

      expect(messages.welcome_to_immich).toBe(expected);
    });

    it('keeps the name Immich in strings outside the overlay', async () => {
      const { default: messages } = await import('#i18n/en.json');

      expect(messages.buy).toBe('Purchase Immich');
      expect(messages.official_immich_resources).toBe('Official Immich Resources');
      expect(messages.admin.backups_hide_reminder_description).toContain('outside of Immich');
      expect(messages.maintenance_restore_source_futo_backups).toBe('FUTO Backups');
    });
  });
});
