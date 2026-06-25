const express = require('express');
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(__dirname));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'monthly-schedule-editor.html'));
});

const CHROME_DATA = path.join(__dirname, '.chrome-data');

// Keep one browser context alive for the lifetime of the server.
// New button clicks open tabs inside it — not new windows.
let context = null;

async function getContext() {
  if (context) return context;

  context = await chromium.launchPersistentContext(CHROME_DATA, {
    channel: 'chrome',   // use the user's real Chrome
    headless: false,
  });

  context.on('close', () => { context = null; });
  return context;
}

async function isLoggedIn(page) {
  // Daum shows a "로그인" link in the top bar when not logged in
  const loginLink = await page.$('a[href*="login"]:has-text("로그인"), .link_login');
  return !loginLink;
}

app.post('/post-to-cafe', async (req, res) => {
  const { title, htmlBody } = req.body;
  res.json({ ok: true });

  try {
    const ctx = await getContext();
    const page = await ctx.newPage();   // new TAB in the same window

    console.log('\n카페 페이지 열기...');
    await page.goto('https://cafe.daum.net/everyday1bean/fJ42', {
      waitUntil: 'domcontentloaded',
    });

    // Wait for login if needed
    if (!(await isLoggedIn(page))) {
      console.log('로그인이 필요합니다. 브라우저에서 로그인해주세요...');
      // Wait until the login link disappears (user logged in), up to 3 min
      await page.waitForFunction(
        () => !document.querySelector('a[href*="login"]:not([href*="logout"])'),
        { timeout: 180_000 }
      );
      console.log('로그인 완료');
    }

    // Click 글쓰기
    console.log('글쓰기 버튼 클릭...');
    const writeBtn = await page.waitForSelector(
      'a:has-text("글쓰기"), button:has-text("글쓰기")',
      { timeout: 10_000 }
    );
    await writeBtn.click();
    await page.waitForTimeout(2500);

    // Fill title
    console.log('제목 입력...');
    const titleSel = 'input[placeholder*="제목"], input[name="subject"], input[name="title"]';
    await page.waitForSelector(titleSel, { timeout: 10_000 });
    await page.fill(titleSel, title);

    // Fill body — Daum's editor is in a contenteditable iframe body
    console.log('본문 입력...');
    let filled = false;
    for (const frame of page.frames()) {
      try {
        const body = await frame.$('body[contenteditable="true"]');
        if (body) {
          await frame.evaluate(html => { document.body.innerHTML = html; }, htmlBody);
          filled = true;
          break;
        }
      } catch {}
    }
    if (!filled) {
      const el = await page.$('[contenteditable="true"]');
      if (el) {
        await page.evaluate(
          html => { document.querySelector('[contenteditable="true"]').innerHTML = html; },
          htmlBody
        );
        filled = true;
      }
    }

    console.log(filled
      ? '✓ 완료 — 검토 후 게시 버튼을 눌러주세요'
      : '⚠ 본문 자동 입력 실패 — 직접 붙여넣기 해주세요'
    );

  } catch (err) {
    console.error('오류:', err.message);
  }
});

const PORT = 3000;
app.listen(PORT, () => {
  console.log(`\n✓ 서버 시작됨`);
  console.log(`  브라우저에서 http://localhost:${PORT} 을 여세요\n`);
});
