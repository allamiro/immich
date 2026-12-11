import { attachEmailLogo, emailLogoCid, emailLogoDataUri } from 'src/fork/brand/email-logo.js';
import { EmailRepository, EmailTemplate } from 'src/repositories/email.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { automock } from 'test/utils.js';

const sendMail = vi.fn();

vi.mock('nodemailer', () => ({
  createTransport: () => ({ sendMail, close: vi.fn() }),
}));

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('email logo', () => {
  let sut: EmailRepository;

  beforeEach(() => {
    sendMail.mockReset();
    // eslint-disable-next-line no-sparse-arrays
    sut = new EmailRepository(automock(LoggingRepository, { args: [, { getEnv: () => ({}) }], strict: false }));
  });

  it('embeds the logo in the rendered email so the template preview shows it', async () => {
    const { html } = await sut.renderEmail({
      template: EmailTemplate.TEST_EMAIL,
      data: { displayName: 'Alen Turing', baseUrl: 'http://localhost' },
      customTemplate: '',
    });

    expect(html).toContain(`src="${emailLogoDataUri}"`);
    expect(html).not.toContain('raw.githubusercontent.com');
  });

  it('sends the logo as an inline attachment next to the other images', async () => {
    const { html, text } = await sut.renderEmail({
      template: EmailTemplate.TEST_EMAIL,
      data: { displayName: 'Alen Turing', baseUrl: 'http://localhost' },
      customTemplate: '',
    });

    await sut.sendEmail({
      to: 'alen@example.com',
      from: 'server@example.com',
      subject: 'Test',
      html,
      text,
      imageAttachments: [{ filename: 'album.jpg', path: '/thumbs/album.jpg', cid: 'album-thumbnail' }],
      smtp: { host: 'localhost' },
    });

    const mail = sendMail.mock.calls[0][0];
    expect(mail.html).toContain(`src="cid:${emailLogoCid}"`);
    expect(mail.html).not.toContain('data:image/png');
    expect(mail.attachments).toEqual([
      expect.objectContaining({ cid: emailLogoCid, contentDisposition: 'inline' }),
      { filename: 'album.jpg', path: '/thumbs/album.jpg', cid: 'album-thumbnail' },
    ]);
    expect(mail.attachments[0].content.subarray(0, 8)).toEqual(pngSignature);
  });

  it('leaves an email without the logo unchanged', () => {
    expect(attachEmailLogo('<p>Hello</p>')).toEqual({ html: '<p>Hello</p>', attachments: [] });
  });
});
