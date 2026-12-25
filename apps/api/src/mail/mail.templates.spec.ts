import { describe, expect, it } from 'vitest';

import { renderMailContent } from './mail.templates';
import type { MailType } from './mail.types';

const ORIGIN = 'https://authority.example';

type ContextOverrides = Partial<{
  webOrigin: string;
  token: string;
  displayName: string;
  roomName: string;
  inviterName: string;
}>;

function render(type: MailType, overrides: ContextOverrides = {}) {
  return renderMailContent(type, {
    webOrigin: ORIGIN,
    token: 'token-123',
    displayName: 'Иван Петров',
    ...overrides,
  });
}

function expectCommonLayout(html: string): void {
  expect(html).toContain('<!doctype html>');
  expect(html).toContain('<html lang="ru">');
  expect(html).toContain('role="presentation"');
  expect(html).toContain('max-width:600px');
  expect(html).toContain('display:none');
  expect(html).toContain('Это автоматическое письмо сервиса');
  expect(html).not.toMatch(/<img\b/i);
  expect(html).not.toMatch(/<link\b/i);
  expect(html).not.toContain('<style');
  expect(html).not.toContain('http://');
}

describe('mail templates', () => {
  it('renders the email verification letter', () => {
    const rendered = render('email_verification');

    expect(rendered.subject).toBe('Подтвердите email — Authority');
    expect(rendered.preheader).toContain('Подтвердите email в Authority');
    expect(rendered.link).toBe(`${ORIGIN}/verify-email?token=token-123`);
    expect(rendered.text).toContain('Здравствуйте, Иван Петров!');
    expect(rendered.text).toContain(rendered.link);
    expect(rendered.text).toContain('Подтвердите адрес электронной почты');
    expect(rendered.html).toContain(rendered.link.replaceAll('&', '&amp;'));
    expect(rendered.html).toContain('Подтвердить email');
    expect(rendered.html).toContain('Если кнопка не открывается');
    expectCommonLayout(rendered.html);
    expect(rendered.subject).not.toContain('token-123');
    expect(rendered.preheader).not.toContain('token-123');
  });

  it('renders the password reset letter', () => {
    const rendered = render('password_reset');

    expect(rendered.subject).toBe('Сброс пароля — Authority');
    expect(rendered.link).toBe(`${ORIGIN}/reset-password?token=token-123`);
    expect(rendered.text).toContain('сброс пароля');
    expect(rendered.text).toContain(rendered.link);
    expect(rendered.html).toContain('Установить новый пароль');
    expectCommonLayout(rendered.html);
    expect(rendered.subject).not.toContain('token-123');
  });

  it('renders the room invitation letter with inviter and room', () => {
    const rendered = render('room_invitation', {
      roomName: 'Frontend',
      inviterName: 'Анна',
    });

    expect(rendered.subject).toBe('Приглашение в комнату «Frontend» — Authority');
    expect(rendered.link).toBe(`${ORIGIN}/rooms/invite?token=token-123`);
    expect(rendered.text).toContain('Анна приглашает вас в комнату «Frontend» в Authority.');
    expect(rendered.html).toContain('Принять приглашение');
    expectCommonLayout(rendered.html);
  });

  it('falls back to neutral invitation wording when optional names are missing', () => {
    const rendered = render('room_invitation');

    expect(rendered.subject).toBe('Приглашение в комнату «Комната» — Authority');
    expect(rendered.text).toContain('Пользователь Authority приглашает вас в комнату «Комната»');
    expect(rendered.text).toContain(rendered.link);
  });

  it('escapes user-controlled fields in HTML and keeps subject/preheader single-line', () => {
    const rendered = render('room_invitation', {
      displayName: 'Пётр <b>& "Тест"',
      roomName: 'Комната\r\nX-Injected <script>alert(1)</script> & "кавычки"',
      inviterName: 'Анна <img src=x onerror=alert(1)> & Co',
    });

    expect(rendered.subject).not.toMatch(/[\r\n]/);
    expect(rendered.subject).toContain('X-Injected <script>alert(1)</script>');
    expect(rendered.preheader).not.toMatch(/[\r\n]/);

    expect(rendered.html).toContain('Пётр &lt;b&gt;&amp; &quot;Тест&quot;');
    expect(rendered.html).toContain(
      'Комната X-Injected &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;кавычки&quot;',
    );
    expect(rendered.html).toContain('Анна &lt;img src=x onerror=alert(1)&gt; &amp; Co');
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).not.toContain('<img');
    expect(rendered.html).not.toContain('<b>');
    expect(rendered.html).not.toContain('X-Injected\r\n');
  });

  it('builds localhost links in development while rejecting non-local HTTP', () => {
    const local = render('email_verification', { webOrigin: 'http://localhost:5173' });

    expect(local.link).toBe('http://localhost:5173/verify-email?token=token-123');
    expect(() => render('email_verification', { webOrigin: 'http://authority.example' })).toThrow(
      /HTTPS or a localhost origin/,
    );
  });
});
