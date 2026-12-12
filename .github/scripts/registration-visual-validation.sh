#!/usr/bin/env bash
# Browser scenarios for Registration Visual Validation. The workflow owns
# orchestration; the wrapper owns detection of CLI errors and result contracts.
set -euo pipefail
: "${REGISTRATION_CLI:?Missing checked CLI wrapper}"
: "${REGISTRATION_CONFIGURATION:?Missing registration configuration}"
case "$REGISTRATION_CONFIGURATION" in
  development|production|dev-emu) ;;
  *) echo "Unsupported configuration: $REGISTRATION_CONFIGURATION" >&2; exit 2 ;;
esac
case "${1:-}" in
initial)
set -euo pipefail
OUT="artifacts/${REGISTRATION_CONFIGURATION}"
URL="http://127.0.0.1:4200/register"

CHECK_SIGNUP_PHOTO=$(cat <<'PLAYWRIGHT'
async (page, layout) => {
  const backdrop = page.locator('.signup-scene:not(.signup-scene--inactive) .signup-backdrop');
  await page.waitForFunction(() => {
    const image = document.querySelector('.signup-scene--original .signup-backdrop');
    const portraitMedia = image?.parentElement.querySelector('source[media]')?.media;
    return image?.complete && image.currentSrc && portraitMedia &&
      matchMedia(portraitMedia).matches === image.currentSrc.includes('signup-shadow-portrait');
  });
  await backdrop.evaluate(image => image.decode());
  const framing = await backdrop.evaluate(image => {
    const box = image.getBoundingClientRect();
    const position = getComputedStyle(image).objectPosition.split(' ');
    const scale = Math.max(box.width / image.naturalWidth, box.height / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    const x = box.left + (box.width - width) * parseFloat(position[0]) / 100;
    const y = box.top + (box.height - height) * parseFloat(position[1]) / 100;
    const source = new URL(image.currentSrc).pathname.split('/').pop();
    const portrait = /^signup-shadow-portrait(?:-640)?\.webp$/.test(source);
    // Bounds of the two heads in each composition.
    const [left, right, top, bottom] = portrait ? [0.285, 0.74, 0.236, 0.397] : [0.07, 0.535, 0.026, 0.46];
    const faces = { left: x + width * left, right: x + width * right, top: y + height * top, bottom: y + height * bottom };
    const header = document.querySelector('app-navbar').getBoundingClientRect();
    const form = document.querySelector('.form-container').getBoundingClientRect();
    const ambientHeader = !!image.closest('.auth-container--initial-stage');
    // Both entry modes now share the continuous header photograph.
    // Preserve the separate framing of the subsequent stages.
    const headerIntegrated = !ambientHeader ||
      (Math.abs(box.top - header.top) <= 2 && box.bottom >= header.bottom);
    const insidePhoto = faces.left >= box.left && faces.right <= box.right &&
      faces.top >= (ambientHeader ? box.top : Math.max(box.top, header.bottom)) &&
      faces.bottom <= box.bottom;
    const clearOfForm = faces.right <= form.left || faces.left >= form.right ||
      faces.bottom <= form.top || faces.top >= form.bottom;
    const viewportWidth = document.documentElement.clientWidth;
    const stacked = form.top >= box.bottom && form.top - box.bottom <= 32 &&
      Math.abs(form.left + form.width / 2 - viewportWidth / 2) <= 2;
    return {
      faces,
      source,
      portrait,
      insidePhoto,
      ambientHeader,
      headerIntegrated,
      clearOfForm,
      stacked,
      photoCoverage: box.width / viewportWidth,
      hasOverflow: document.documentElement.scrollWidth > viewportWidth + 1,
    };
  });
  if (!framing.insidePhoto || !framing.clearOfForm || !framing.headerIntegrated) {
    throw new Error('Signup portrait is cropped or covered by the form: ' + JSON.stringify(framing));
  }
  if (framing.hasOverflow ||
      (layout === 'stacked' && (!framing.portrait || !framing.stacked || framing.photoCoverage < 0.99)) ||
      (layout === 'side-by-side' && (framing.source !== 'signup-shadow.webp' || framing.stacked || framing.photoCoverage < 0.60))) {
    throw new Error('Signup photo or form lost space at this viewport: ' + JSON.stringify(framing));
  }
  const clip = {
    x: Math.floor((framing.faces.left + framing.faces.right) / 2) - 48,
    y: Math.floor((framing.faces.top + framing.faces.bottom) / 2) - 32,
    width: 96,
    height: 64,
  };
  const painted = await page.screenshot({ clip, animations: 'disabled' });
  const hidden = await page.screenshot({
    clip,
    animations: 'disabled',
    style: '.signup-backdrop { visibility: hidden !important; }',
  });

  const changed = await page.evaluate(async ([painted, hidden]) => {
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 64;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    async function pixels(base64) {
      const image = new Image();
      image.src = 'data:image/png;base64,' + base64;
      await image.decode();
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, canvas.width, canvas.height).data;
    }
    const before = await pixels(painted);
    const after = await pixels(hidden);
    let different = 0;
    for (let i = 0; i < before.length; i += 4) {
      const delta = Math.abs(before[i] - after[i]) +
        Math.abs(before[i + 1] - after[i + 1]) +
        Math.abs(before[i + 2] - after[i + 2]);
      if (delta > 24) different++;
    }
    return different / (canvas.width * canvas.height);
  }, [painted.toString('base64'), hidden.toString('base64')]);

  if (changed < 0.15) {
    throw new Error('Signup backdrop is loaded but not visible in the screenshot. Changed pixel ratio: ' + changed);
  }
  // Confirm that the header actually contains photographic pixels,
  // not just a transparent navbar above a solid-colored band.
  let headerPainted = null;
  if (framing.ambientHeader) {
    const header = await page.locator('app-navbar').boundingBox();
    const headerClip = { x: 0, y: 0,
      width: Math.floor(Math.min(320, page.viewportSize().width)),
      height: Math.floor(Math.min(48, header.height)) };
    const visibleHeader = await page.screenshot({ clip: headerClip, animations: 'disabled' });
    const hiddenHeader = await page.screenshot({
      clip: headerClip, animations: 'disabled',
      style: '.signup-backdrop { visibility: hidden !important; }',
    });
    headerPainted = await page.evaluate(async ([visible, hidden, width, height]) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      async function pixels(data) {
        const image = new Image();
        image.src = 'data:image/png;base64,' + data;
        await image.decode();
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, width, height).data;
      }
      const before = await pixels(visible);
      const after = await pixels(hidden);
      let count = 0;
      for (let i = 0; i < before.length; i += 4) {
        if (Math.abs(before[i] - after[i]) + Math.abs(before[i + 1] - after[i + 1]) +
            Math.abs(before[i + 2] - after[i + 2]) > 6) count++;
      }
      return count / (width * height);
    }, [visibleHeader.toString('base64'), hiddenHeader.toString('base64'), headerClip.width, headerClip.height]);
    if (headerPainted < 0.005) {
      throw new Error('Signup header is not showing the continuous photograph: ' + headerPainted);
    }
  }
  return { changedPixelRatio: changed, headerPainted, faces: framing.faces, source: framing.source };
}
PLAYWRIGHT
)

CHECK_NICKNAME_ERROR=$(cat <<'PLAYWRIGHT'
async (page) => {
  const submit = page.locator('button[type=submit]');
  const submitTop = () => submit.evaluate(button => button.getBoundingClientRect().top + scrollY);
  const before = await submitTop();
  await submit.click();

  const tooltip = page.locator('.mat-mdc-tooltip-surface').filter({
    hasText: /^Informe seu apelido\.$/,
  });
  await tooltip.waitFor({ state: 'visible' });
  const description = page.locator('#apelidoTooltip.sr-only[role=alert][aria-live=polite]');
  if (await description.textContent() !== 'Informe seu apelido.') {
    throw new Error('Nickname feedback needs an accessible description');
  }
  if (Math.abs(await submitTop() - before) > 1) {
    throw new Error('Nickname error must not move the submit button');
  }

  const viewport = page.viewportSize();
  const box = await tooltip.boundingBox();
  const nickname = await page.locator('#apelidoPrincipal').boundingBox();
  const complement = await page.locator('#complementoApelido').boundingBox();
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  if (!box || box.x < -1 || box.x + box.width > viewport.width + 1 || scrollWidth > viewport.width + 1) {
    throw new Error('Nickname tooltip escaped the viewport');
  }
  if (!nickname || !complement || Math.abs(nickname.width - complement.width) > 1 ||
      Math.abs(nickname.height - complement.height) > 1) {
    throw new Error('Nickname and complement inputs must match in size');
  }
  return { tooltip: box, nicknameWidth: nickname.width, complementWidth: complement.width };
}
PLAYWRIGHT
)

bash "$REGISTRATION_CLI" open "$URL"

bash "$REGISTRATION_CLI" run-code "async (page) => {
  const checkPhoto = $CHECK_SIGNUP_PHOTO;
  const results = [];
  for (const [width, height, layout] of [
    [320, 480, 'stacked'],
    [844, 390, 'side-by-side'],
    [768, 1024, 'stacked'],
    [1920, 520, 'side-by-side'],
    [3440, 1440, 'side-by-side'],
  ]) {
    await page.setViewportSize({ width, height });
    results.push({ width, height, layout, ...(await checkPhoto(page, layout)) });
  }
  return results;
}" | tee "$OUT/responsive-photo-framing.log"

bash "$REGISTRATION_CLI" resize 1920 520
bash "$REGISTRATION_CLI" run-code "$CHECK_SIGNUP_PHOTO" | tee "$OUT/short-desktop-framing.log"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/short-desktop-framing.png"

bash "$REGISTRATION_CLI" resize 320 640
bash "$REGISTRATION_CLI" run-code "$CHECK_SIGNUP_PHOTO" | tee "$OUT/narrow-mobile-framing.log"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/narrow-mobile-framing.png"

bash "$REGISTRATION_CLI" resize 1072 1744
bash "$REGISTRATION_CLI" run-code "$CHECK_SIGNUP_PHOTO" | tee "$OUT/tall-window-photo-paint.log"
bash "$REGISTRATION_CLI" run-code "async (page) => {
  const metrics = await page.evaluate(() => {
    const photo = document.querySelector('.signup-scene--original .signup-backdrop').getBoundingClientRect();
    const form = document.querySelector('.form-container').getBoundingClientRect();
    return {
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      photoWidth: photo.width,
      formCenter: form.left + form.width / 2,
      gap: form.top - photo.bottom,
    };
  });
  if (metrics.photoWidth < metrics.width - 1 || metrics.scrollWidth > metrics.width + 1 ||
      Math.abs(metrics.formCenter - metrics.width / 2) > 2 || metrics.gap < 0 || metrics.gap > 32) {
    throw new Error('Tall signup layout must keep the photo at full width and the centered form close below it');
  }
  return metrics;
}" | tee "$OUT/tall-window-layout.log"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/tall-window-framing.png"

bash "$REGISTRATION_CLI" resize 1440 1000
bash "$REGISTRATION_CLI" reload
bash "$REGISTRATION_CLI" snapshot --filename="$OUT/desktop-initial.accessibility.yml"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/desktop-initial.png"
bash "$REGISTRATION_CLI" run-code "$CHECK_SIGNUP_PHOTO" | tee "$OUT/desktop-photo-paint.log"
bash "$REGISTRATION_CLI" run-code "async (page) => {
  await page.locator('.signup-scene:not(.signup-scene--inactive) .signup-backdrop').evaluate(image => image.decode());
  const metrics = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
    introVisible: !!document.querySelector('.form-container form > header')?.getClientRects().length,
    title: document.querySelector('#register-section-title')?.textContent?.trim() || '',
    submitVisible: !!document.querySelector('button[type=submit]')?.getClientRects().length,
    emailVisible: !!document.querySelector('#email')?.getClientRects().length,
    nicknameVisible: !!document.querySelector('#apelidoPrincipal')?.getClientRects().length,
    nicknameFieldsPresent: !!document.querySelector('#apelidoPrincipal, #complementoApelido'),
    laterFieldsPresent: !!document.querySelector('#password, #maioridade-inicial, #termos'),
    viewportImage: document.querySelector('.signup-image')?.getBoundingClientRect().toJSON(),
    bodyWidth: document.documentElement.clientWidth,
    bodyHeight: document.documentElement.clientHeight,
    photoSource: document.querySelector('.signup-backdrop')?.currentSrc.endsWith('signup-shadow.webp'),
    footerCount: document.querySelectorAll('.public-footer').length,
    footer: document.querySelector('.public-footer')?.getBoundingClientRect().toJSON(),
    footerDocs: Array.from(document.querySelectorAll('.public-footer nav.legal-top a'), link => new URL(link.href).pathname),
    termsReturn: new URL(Array.from(document.querySelectorAll('.public-footer nav.legal-top a')).find(link => new URL(link.href).pathname === '/termos-e-condicoes').href).searchParams.get('retorno'),
    formStart: document.querySelector('.form-container')?.getBoundingClientRect().left ?? 0,
    formBottom: document.querySelector('.form-container')?.getBoundingClientRect().bottom ?? 0,
    footerRoot: !!document.querySelector('app-root > app-footer .public-footer'),
    formHeight: document.querySelector('.form-container')?.getBoundingClientRect().height ?? 0,
    cardParts: Array.from(document.querySelectorAll('.form-container > *, .form-container form > *'))
      .filter(el => getComputedStyle(el).position !== 'absolute' && el.getClientRects().length)
      .map(el => ({ element: el.tagName, className: el.className, height: el.getBoundingClientRect().height })),
    controlHeights: Array.from(document.querySelectorAll('.form-container input.app-control, .form-container button[type=submit], .form-container .login-redirect a'))
      .filter(el => el.getClientRects().length)
      .map(el => ({ id: el.id, tag: el.tagName, height: el.getBoundingClientRect().height })),
    nicknameRow: Math.abs(
      (document.querySelector('#apelidoPrincipal')?.getBoundingClientRect().top ?? 0) -
      (document.querySelector('#complementoApelido')?.getBoundingClientRect().top ?? 0)
    ) <= 8,
    nextAction: document.querySelector('app-register-progress .next strong')?.textContent?.trim(),
  }));
  console.log(JSON.stringify(metrics));
  if (metrics.scrollWidth > metrics.viewportWidth + 1) {
    throw new Error('Desktop initial state has horizontal overflow');
  }
  if (!metrics.introVisible || !metrics.title || !metrics.submitVisible) {
    throw new Error('Desktop initial registration shell is incomplete');
  }
  const emailFirst = '${REGISTRATION_CONFIGURATION}' === 'dev-emu';
  if (metrics.laterFieldsPresent || (emailFirst
      ? !metrics.emailVisible || metrics.nicknameFieldsPresent
      : !metrics.nicknameVisible || metrics.emailVisible || !metrics.nicknameRow)) {
    throw new Error('Desktop must show exactly the fields for the first signup step');
  }
  // The institutional footer now follows the entire public surface, rather than
  // consuming space inside the initial viewport. Photo paint/framing remains checked separately.
  if (!metrics.photoSource || !metrics.viewportImage || Math.abs(metrics.viewportImage.width - metrics.bodyWidth) > 1 ||
      Math.abs(metrics.viewportImage.top) > 2 || metrics.viewportImage.bottom < metrics.viewportHeight - 2) {
    throw new Error('Desktop must show the photographic background across the first viewport: ' + JSON.stringify(metrics));
  }
  if (metrics.footerCount !== 1 || !metrics.footerRoot || !metrics.footer ||
      Math.abs(metrics.footer.top - metrics.viewportImage.bottom) > 2 || metrics.footer.top < metrics.formBottom ||
      metrics.footerDocs.length !== 4 || metrics.termsReturn !== '/register' ||
      metrics.footerDocs.some(path => !['/politica-de-privacidade', '/termos-e-condicoes', '/politica-de-cookies', '/solicitar-retirada-de-conteudo'].includes(path))) {
    throw new Error('Desktop institutional footer must follow the complete signup surface: ' + JSON.stringify(metrics));
  }
  if (!metrics.formHeight || metrics.formHeight > 420) {
    throw new Error('Desktop signup form must stay compact: ' + JSON.stringify({ height: metrics.formHeight, limit: 420, parts: metrics.cardParts, controls: metrics.controlHeights }));
  }
  if (metrics.controlHeights.length < 3 || metrics.controlHeights.some(control => control.height < 44)) {
    throw new Error('Desktop signup controls lost canonical touch size: ' + JSON.stringify(metrics.controlHeights));
  }
  const expectedAction = emailFirst ? 'Abrir o link de confirmação' : 'Configure seu acesso';
  if (metrics.formStart < metrics.viewportWidth * 0.52 || metrics.nextAction !== expectedAction) {
    throw new Error('Desktop must keep the form to the right and show the next signup screen');
  }
  return metrics;
}" | tee "$OUT/desktop-initial.metrics.log"

if [ "$REGISTRATION_CONFIGURATION" != 'dev-emu' ]; then
  bash "$REGISTRATION_CLI" run-code "$CHECK_NICKNAME_ERROR" | tee "$OUT/desktop-invalid.metrics.log"
  bash "$REGISTRATION_CLI" snapshot --filename="$OUT/desktop-invalid.accessibility.yml"
  bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/desktop-invalid.png"
fi

bash "$REGISTRATION_CLI" resize 390 844
bash "$REGISTRATION_CLI" reload
bash "$REGISTRATION_CLI" snapshot --filename="$OUT/mobile-initial.accessibility.yml"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/mobile-initial.png"
bash "$REGISTRATION_CLI" run-code "$CHECK_SIGNUP_PHOTO" | tee "$OUT/mobile-photo-paint.log"
bash "$REGISTRATION_CLI" run-code "async (page) => {
  await page.locator('.signup-scene:not(.signup-scene--inactive) .signup-backdrop').evaluate(image => image.decode());
  const metrics = await page.evaluate(() => {
    const formRect = document.querySelector('.form-container')?.getBoundingClientRect();
    const inputRect = document.querySelector('#email, .signup-pair--nickname')?.getBoundingClientRect();
    return {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      viewportImage: document.querySelector('.signup-image')?.getBoundingClientRect().toJSON(),
      bodyWidth: document.documentElement.clientWidth,
      bodyHeight: document.documentElement.clientHeight,
      footer: document.querySelector('.public-footer')?.getBoundingClientRect().toJSON(),
      formBottom: formRect?.bottom,
      formStart: formRect?.top ?? 0,
      formHeight: formRect?.height ?? 0,
      formVisible: !!document.querySelector('.form-container')?.getClientRects().length,
      submitVisible: !!document.querySelector('button[type=submit]')?.getClientRects().length,
      formWidth: formRect?.width ?? 0,
      firstInputWidth: inputRect?.width ?? 0,
    };
  });
  console.log(JSON.stringify(metrics));
  if (metrics.scrollWidth > metrics.viewportWidth + 1) {
    throw new Error('Mobile initial state has horizontal overflow');
  }
  if (!metrics.viewportImage || Math.abs(metrics.viewportImage.width - metrics.bodyWidth) > 1 ||
      Math.abs(metrics.viewportImage.top) > 2 || metrics.viewportImage.bottom < metrics.viewportHeight - 2 || metrics.formStart < 190) {
    throw new Error('Mobile must show the artwork across the first viewport and above the form: ' + JSON.stringify(metrics));
  }
  if (!metrics.footer || Math.abs(metrics.footer.top - metrics.viewportImage.bottom) > 2 ||
      metrics.footer.top < metrics.formBottom) {
    throw new Error('Mobile institutional footer must follow the complete signup surface: ' + JSON.stringify(metrics));
  }
  if (!metrics.formVisible || !metrics.submitVisible || !metrics.formHeight || metrics.formHeight > 435) {
    throw new Error('Mobile initial registration form is incomplete');
  }
  // In the normal 390x844 entry, the decoration must not postpone the
  // first form; keep the existing portrait, control and footer assertions.
  if (metrics.viewportWidth === 390 && metrics.viewportHeight === 844 &&
      (metrics.formStart > 310 || metrics.formBottom > metrics.viewportHeight + 1)) {
    throw new Error('Mobile signup must prioritize the complete first form: ' + JSON.stringify(metrics));
  }
  if (metrics.formWidth < metrics.viewportWidth * 0.85) {
    throw new Error('Mobile form card is not using the available viewport width');
  }
  if (metrics.firstInputWidth < metrics.viewportWidth * 0.70) {
    throw new Error('Mobile form controls are compressed into a narrow column');
  }
  const appearance = await page.evaluate(() => {
    const card = document.querySelector('.signup-layout .form-container');
    const submit = card.querySelector('button[type=submit]');
    const input = card.querySelector('input.app-control');
    const token = name => {
      const probe = document.createElement('span');
      probe.style.color = 'var(' + name + ')';
      card.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    const light = !document.documentElement.classList.contains('dark-mode');
    return {
      card: getComputedStyle(card).backgroundColor,
      expectedCard: token('--public-presentation-card-dark'),
      text: getComputedStyle(card).color,
      expectedText: token('--public-presentation-text'),
      submit: getComputedStyle(submit).backgroundColor,
      expectedSubmit: token('--public-presentation-accent'),
      submitText: getComputedStyle(submit).color,
      expectedSubmitText: token('--public-presentation-on-accent'),
      field: getComputedStyle(input).backgroundColor,
      expectedField: light ? token('--public-form-light-field') : null,
    };
  });
  if (appearance.card !== appearance.expectedCard || appearance.text !== appearance.expectedText ||
      appearance.submit !== appearance.expectedSubmit || appearance.submitText !== appearance.expectedSubmitText ||
      (appearance.expectedField !== null && appearance.field !== appearance.expectedField)) {
    throw new Error('Mobile signup ambient presentation diverged: ' + JSON.stringify(appearance));
  }
  await page.getByRole('link', { name: 'Política de Privacidade' }).press('Enter');
  await page.waitForURL(url => url.pathname === '/politica-de-privacidade' &&
    url.searchParams.get('retorno') === '/register', { timeout: 10000 });
  await page.locator('#privacy-title').waitFor({ state: 'visible' });
  await page.getByRole('link', { name: 'Voltar', exact: true }).click();
  await page.waitForURL(url => url.pathname === '/register');
  await page.locator('.public-footer').waitFor({ state: 'visible' });

  await page.setViewportSize({ width: 390, height: 500 });
  await page.locator('.signup-image').waitFor({ state: 'visible' });
  await page.locator('.signup-scene:not(.signup-scene--inactive) .signup-backdrop').evaluate(image => image.decode());
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  });
  // Read document geometry only after viewport units, fonts and scroll
  // anchoring have settled; do not compare pre-resize and post-resize values.
  const settledGeometry = async () => page.evaluate(async () => {
    const read = () => {
      const photo = document.querySelector('.signup-image').getBoundingClientRect();
      const footer = document.querySelector('.public-footer').getBoundingClientRect();
      return { y: window.scrollY, width: innerWidth, height: innerHeight,
        photoTop: photo.top, photoBottom: photo.bottom, footerTop: footer.top,
        footerBottom: footer.bottom, documentHeight: document.documentElement.scrollHeight };
    };
    let previous = read();
    let stable = 0;
    const deadline = performance.now() + 3000;
    while (performance.now() < deadline) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const current = read();
      stable = current.width === 390 && current.height === 500 &&
        Object.keys(current).every(key => Math.abs(current[key] - previous[key]) < 0.25)
        ? stable + 1 : 0;
      if (stable >= 4) return current;
      previous = current;
    }
    throw new Error('Registration scroll geometry did not settle: ' + JSON.stringify(previous));
  });
  const initial = await settledGeometry();
  if (Math.abs(initial.y) > 1 || Math.abs(initial.photoTop) > 2 ||
      Math.abs(initial.photoBottom - initial.footerTop) > 2) {
    throw new Error('Registration scroll baseline is invalid: ' + JSON.stringify(initial));
  }
  await page.locator('.public-footer').scrollIntoViewIfNeeded();
  const scrolled = await settledGeometry();
  const documentPhotoDelta = Math.abs(scrolled.photoBottom + scrolled.y - initial.photoBottom - initial.y);
  if (scrolled.y <= 0 || documentPhotoDelta > 2 ||
      Math.abs(scrolled.photoBottom - scrolled.footerTop) > 2 || scrolled.footerBottom > scrolled.height + 1) {
    throw new Error('The photo must scroll with the document and end before the reachable institutional footer: ' +
      JSON.stringify({ initial, scrolled, documentPhotoDelta }));
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  return metrics;
}" | tee "$OUT/mobile-initial.metrics.log"

if [ "$REGISTRATION_CONFIGURATION" != 'dev-emu' ]; then
  bash "$REGISTRATION_CLI" run-code "$CHECK_NICKNAME_ERROR" | tee "$OUT/mobile-invalid.metrics.log"
  bash "$REGISTRATION_CLI" snapshot --filename="$OUT/mobile-invalid.accessibility.yml"
  bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/mobile-invalid.png"
fi
;;

nickname)
set -euo pipefail
OUT="artifacts/${REGISTRATION_CONFIGURATION}"

bash "$REGISTRATION_CLI" run-code "async (page) => {
  let releaseLookup;
  const lookups = [];
  const lookupReady = new Promise(resolve => { releaseLookup = resolve; });
  await page.route('**/getRegistrationNicknameAvailability', async route => {
    const request = route.request();
    const isPost = request.method() === 'POST';
    if (isPost) {
      lookups.push(request.postDataJSON()?.data?.nickname);
      await lookupReady;
    }
    const key = isPost ? request.postDataJSON()?.data?.nickname : null;
    const status = key === 'ocupadoteste' ? 'taken'
      : key === 'semresposta' ? 'unconfirmed' : 'available';
    await route.fulfill({
      status: 200,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': '*',
      },
      json: { result: { status } },
    });
  });
  const nickname = page.locator('#apelidoPrincipal');
  const complement = page.locator('#complementoApelido');
  const submit = page.locator('button[type=submit]');
  await nickname.fill('visualteste');
  await complement.focus();
  await page.locator('.nickname-indicator--checking').waitFor({ state: 'visible' });
  const pendingSubmit = await submit.boundingBox();
  releaseLookup();
  const indicator = page.locator('.nickname-indicator--checked');
  await indicator.waitFor({ state: 'visible' });
  const checkedSubmit = await submit.boundingBox();
  if (!pendingSubmit || !checkedSubmit || Math.abs(checkedSubmit.y - pendingSubmit.y) > 1) {
    throw new Error('Nickname confirmation must not move the submit button');
  }
  if (await page.locator('#apelidoStatus').textContent().then(text => text.trim()) !== 'Apelido disponível') {
    throw new Error('Nickname confirmation needs an accessible description');
  }
  for (const width of [390, 1077]) {
    await page.setViewportSize({ width, height: 950 });
    const iconBox = await indicator.boundingBox();
    const inputBox = await nickname.boundingBox();
    if (!iconBox || !inputBox || iconBox.x <= inputBox.x || iconBox.y < inputBox.y ||
        iconBox.x + iconBox.width >= inputBox.x + inputBox.width ||
        iconBox.y + iconBox.height > inputBox.y + inputBox.height) {
      throw new Error('Nickname confirmation must fit inside the input');
    }
    const screenshot = width === 390 ? 'mobile-nickname-checked.png' : 'desktop-nickname-checked.png';
    await page.screenshot({ path: '$OUT/' + screenshot, fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await indicator.click();
  await page.locator('.mat-mdc-tooltip-surface').filter({
    hasText: /^Apelido disponível$/,
  }).waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await nickname.fill('ocupadoteste');
  await complement.focus();
  const rejected = page.locator('.nickname-indicator--rejected');
  const occupiedTooltip = page.locator('.mat-mdc-tooltip-surface').filter({
    hasText: 'Este apelido já está em uso.',
  });
  await occupiedTooltip.waitFor({ state: 'visible' });
  const shownAt = Date.now();
  await occupiedTooltip.waitFor({ state: 'hidden', timeout: 4500 });
  if (Date.now() - shownAt < 2200) {
    throw new Error('Nickname error disappeared before it could be read');
  }
  await rejected.click();
  await occupiedTooltip.waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await nickname.fill('dd');
  await page.locator('.mat-mdc-tooltip-surface').filter({
    hasText: 'Use de 4 a 12 caracteres no apelido.',
  }).waitFor({ state: 'visible' });
  await nickname.fill('ApelidoTeste');
  await complement.fill('Inv@lido');
  await indicator.waitFor({ state: 'visible' });
  await page.locator('.mat-mdc-tooltip-surface').filter({
    hasText: 'Use letras sem acento, números, ponto, hífen ou sublinhado.',
  }).waitFor({ state: 'visible' });
  await complement.fill('Complemento1');
  await page.waitForTimeout(800);
  await nickname.focus();
  if (lookups.join(',') !== 'visualteste,ocupadoteste,ApelidoTeste') {
    throw new Error('Availability must be queried only for the principal, once per change: ' + lookups.join(','));
  }
  await indicator.waitFor({ state: 'visible' });
  await nickname.fill('semresposta');
  await complement.focus();
  const uncertain = page.locator('.nickname-indicator--warning');
  await uncertain.waitFor({ state: 'visible' });
  await submit.click();
  await uncertain.waitFor({ state: 'visible' });
  if (await indicator.count() || await page.locator('#email').count()) {
    throw new Error('Unconfirmed availability must not approve the nickname or advance the form');
  }
  await nickname.fill('ApelidoTeste');
  await complement.focus();
  await indicator.waitFor({ state: 'visible' });
  await submit.click();
  await page.locator('#email').waitFor({ state: 'visible' });
}"
;;

next)
set -euo pipefail
OUT="artifacts/$SIGNUP_CONFIGURATION"

if [ "$SIGNUP_CONFIGURATION" = "dev-emu" ]; then
  bash "$REGISTRATION_CLI" run-code "async (page) => {
    const heading = page.getByRole('heading', { name: 'A próxima aventura começa aqui', exact: true });
    await heading.waitFor({ state: 'visible' });
    const send = page.getByRole('button', { name: 'Continuar com e-mail', exact: true });
    await send.click();
    const email = page.locator('#email');
    await page.locator('#email[aria-invalid=true]').waitFor({ state: 'visible' });
    const step = await page.locator('app-register-progress [aria-current=step]').textContent();
    const summary = await page.locator('app-register-progress .summary').textContent();
    if (!step.includes('E-mail') || summary.trim() !== 'Etapa 1 de 5' ||
        await page.locator('#apelidoPrincipal, #password, #confirmPassword, #termos').count()) {
      throw new Error('Email-link signup must start with the email field');
    }
    await page.locator('.login-redirect').getByRole('link', { name: 'Entrar', exact: true }).waitFor();
    await email.fill('visual@example.test');
    await page.reload();
    if (await email.inputValue() !== 'visual@example.test') {
      throw new Error('Reloading before the link is sent must preserve the email');
    }
  }"
  bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/mobile-email-confirmation.png"

  bash "$REGISTRATION_CLI" run-code "async (page) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const email = 'visual@example.test';
    await page.getByRole('button', { name: 'Continuar com e-mail', exact: true }).click();
    await page.getByRole('heading', { name: 'Confira seu e-mail', exact: true }).waitFor();
    if (await page.locator('#email').count() || (await page.locator('.form-container').textContent()).includes(email)) {
      throw new Error('The waiting screen must clear the visible email field');
    }
    await page.reload();
    await page.getByRole('heading', { name: 'Confira seu e-mail', exact: true }).waitFor();
    const before = await page.locator('.form-container').boundingBox();
    const codes = await page.request.get('http://127.0.0.1:9099/emulator/v1/projects/demo-registration-visual/oobCodes');
    if (!codes.ok()) throw new Error('Auth Emulator did not return the link list');
    const { oobCodes } = await codes.json();
    const link = oobCodes.findLast(entry => entry.email === email && entry.requestType === 'EMAIL_SIGNIN');
    if (!link) throw new Error('Auth Emulator did not issue the confirmation link');

    await page.route('**/inspectEmailLinkRegistration', route => route.fulfill({
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'content-type, authorization, x-firebase-appcheck, firebase-instance-id-token',
      },
      json: { result: { state: 'confirm' } },
    }));
    await page.goto(link.oobLink);
    const confirm = page.getByRole('button', { name: 'Confirmar e continuar', exact: true });
    await confirm.waitFor({ state: 'visible' });
    await page.getByRole('heading', { name: 'Confirme sua maioridade', exact: true }).waitFor();
    const loginLink = await page.locator('a').evaluateAll(links => links.some(link => link.getAttribute('href') === '/login'));
    if (await page.locator('input[type=email]').count() || loginLink ||
        await page.locator('app-register-progress .next strong').textContent() !== 'Definir sua senha') {
      throw new Error('Link return must offer password as the next step without email or login fields');
    }
    const after = await page.locator('.form-container').boundingBox();
    if (!before || !after || Math.abs(before.x - after.x) > 2 || Math.abs(before.width - after.width) > 2) {
      throw new Error('Opening the confirmation link changed the desktop card layout: ' + JSON.stringify({ before, after }));
    }
    if (await page.locator('app-root > app-footer .public-footer').count() !== 1 ||
        await page.locator('.public-footer').count() !== 1 ||
        !(await page.locator('app-register-progress [aria-current=step]').textContent()).includes('18+')) {
      throw new Error('Link return must retain the root institutional footer and show the adult declaration step');
    }
    const checkPhoto = async (filename) => {
      const photo = page.locator('.email-link-photo');
      // A seleção responsiva de picture é assíncrona após resize. decode()
      // sozinho pode observar a fonte anterior ou ainda sem currentSrc.
      try {
        await page.waitForFunction(expected => {
          const image = document.querySelector('.email-link-photo');
          return image?.complete && image.naturalWidth > 0 &&
            !!image.currentSrc && new URL(image.currentSrc).pathname.endsWith('/' + expected);
        }, filename, { timeout: 10000 });
        await photo.evaluate(image => image.decode());
      } catch (error) {
        const state = await page.evaluate(() => {
          const image = document.querySelector('.email-link-photo');
          return { source: image?.currentSrc, complete: image?.complete,
            naturalWidth: image?.naturalWidth, viewport: innerWidth,
            portrait: matchMedia('(orientation: portrait)').matches };
        });
        throw new Error('Link return photo did not settle: ' + JSON.stringify({ filename, state }) + '; ' + error.message);
      }
      const metrics = await photo.evaluate(image => ({
        asset: image.currentSrc ? new URL(image.currentSrc).pathname : '',
        photo: image.getBoundingClientRect().toJSON(),
        navbarBottom: document.querySelector('app-navbar').getBoundingClientRect().bottom,
        footerTop: document.querySelector('.public-footer').getBoundingClientRect().top,
        viewport: document.documentElement.clientWidth,
        viewportHeight: window.innerHeight,
        pageWidth: document.documentElement.scrollWidth,
        objectFit: getComputedStyle(image).objectFit,
      }));
      if (!metrics.asset.endsWith('/' + filename) || metrics.objectFit !== 'cover' ||
          Math.abs(metrics.photo.top - metrics.navbarBottom) > 2 ||
          Math.abs(metrics.photo.bottom - metrics.footerTop) > 2 ||
          metrics.photo.bottom < metrics.viewportHeight - 2 ||
          Math.abs(metrics.photo.left) > 2 || Math.abs(metrics.photo.right - metrics.viewport) > 2 ||
          metrics.pageWidth > metrics.viewport + 1) {
        throw new Error('Link return photo must cover the viewport below the navbar and end before the institutional footer: ' + JSON.stringify({ filename, metrics }));
      }
    };
    await checkPhoto('signup-email-link-wide.webp');
    await page.screenshot({ path: '$OUT/desktop-email-link-return.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await checkPhoto('signup-email-link-portrait.webp');
    await page.screenshot({ path: '$OUT/mobile-email-link-return.png', fullPage: true });

    await page.reload();
    await page.getByText('Abra o link recebido no e-mail ou solicite um novo link.').waitFor();
    if (await confirm.count() || await page.getByRole('link', { name: 'Solicitar novo link' }).count() !== 1) {
      throw new Error('Direct return without a link must offer recovery instead of the form');
    }
  }"
  bash "$REGISTRATION_CLI" console error > "$OUT/browser-console-errors.log" || true
  bash "$REGISTRATION_CLI" close
  exit 0
fi

bash "$REGISTRATION_CLI" run-code "async (page) => {
  if (await page.locator('app-register-progress .next strong').textContent() !== 'Confirme para criar a conta') {
    throw new Error('Access step must explain that confirmations come next');
  }
  if (await page.locator('#apelidoPrincipal, #maioridade-inicial, #termos').count()) {
    throw new Error('Access step must show only the credentials');
  }
  const password = await page.locator('#password').boundingBox();
  const confirmation = await page.locator('#confirmPassword').boundingBox();
  if (!password || !confirmation || Math.abs(password.y - confirmation.y) > 8 || Math.min(password.width, confirmation.width) < 90) {
    throw new Error('Access step must fit both password fields on a readable row at 390px');
  }
  await page.locator('#email').fill('visual@example.test');
  await page.locator('#password').fill('Teste123');
  await page.locator('#confirmPassword').fill('Teste123');
}"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/mobile-access.png"

bash "$REGISTRATION_CLI" run-code "async (page) => {
  await page.locator('button[type=submit]').click();
  await page.locator('#maioridade-inicial').waitFor({ state: 'visible' });
  if (await page.locator('app-register-progress .next strong').textContent() !== 'Confirmar seu e-mail') {
    throw new Error('Confirmations must lead to email verification');
  }
  if (await page.locator('#apelidoPrincipal, #email, #password').count()) {
    throw new Error('Confirmations must be shown separately from credentials');
  }
}"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/mobile-confirmations.png"

bash "$REGISTRATION_CLI" run-code "async (page) => {
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  if (await page.locator('#email').inputValue() !== 'visual@example.test') {
    throw new Error('Going back must preserve the credentials in the form');
  }
}"

bash "$REGISTRATION_CLI" console error > "$OUT/browser-console-errors.log" || true
bash "$REGISTRATION_CLI" close
;;

network)
set -euo pipefail
bash "$REGISTRATION_CLI" open "http://127.0.0.1:4200/register"
bash "$REGISTRATION_CLI" resize 390 844
bash "$REGISTRATION_CLI" run-code "async (page) => {
  const context = page.context();
  const cdp = await context.newCDPSession(page);
  const emailFirst = '${REGISTRATION_CONFIGURATION}' === 'dev-emu';
  const field = page.locator(emailFirst ? '#email' : '#apelidoPrincipal');
  const value = emailFirst ? 'visual@example.test' : 'PerfilTeste';
  try {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await field.fill(value);
    const notice = page.locator('app-global-network-status');
    const offlineNotice = notice.getByText('Sem conexão detectada', { exact: true });
    const onlineNotice = notice.getByText('Conexão detectada novamente', { exact: true });
    await context.setOffline(true);
    await offlineNotice.waitFor({ state: 'visible' });
    await page.waitForFunction(() => navigator.onLine === false);
    // A notificação canônica é transitória. Observar antes de reconectar e
    // não confundir o sinal do navegador com a disponibilidade do backend.
    await Promise.all([
      onlineNotice.waitFor({ state: 'visible' }),
      context.setOffline(false),
    ]);
    await page.waitForFunction(() => navigator.onLine === true);
    await offlineNotice.waitFor({ state: 'hidden' });
    if (await field.inputValue() !== value) {
      throw new Error('Reconnecting must preserve the signup form input');
    }
  } finally {
    await context.setOffline(false);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await cdp.detach();
  }
}"

bash "$REGISTRATION_CLI" close
;;

onboarding)
set -euo pipefail
OUT="artifacts/${REGISTRATION_CONFIGURATION}/onboarding"
BASE="http://127.0.0.1:4200"
mkdir -p "$OUT/welcome" "$OUT/profile"

bash "$REGISTRATION_CLI" open "$BASE/register/welcome?verificationEmail=failed"
bash "$REGISTRATION_CLI" resize 1440 1000
bash "$REGISTRATION_CLI" run-code "async (page) => {
  await page.waitForSelector('.welcome-card', { state: 'visible' });
  const metrics = await page.evaluate(() => {
    const root = document.querySelector('.welcome-container');
    const card = document.querySelector('.welcome-card');
    const alert = document.querySelector('.welcome-alert');
    const buttons = Array.from(document.querySelectorAll('.welcome-card button')).filter((el) => el.getClientRects().length);
    const rootRect = root?.getBoundingClientRect();
    return {
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      rootWidth: rootRect?.width ?? 0,
      cardVisible: !!card?.getClientRects().length,
      alertVisible: !!alert?.getClientRects().length,
      buttonCount: buttons.length,
      shortButtons: buttons.filter((el) => el.getBoundingClientRect().height < 40).map((el) => el.textContent?.trim()),
    };
  });
  console.log(JSON.stringify(metrics));
  if (metrics.scrollWidth > metrics.viewportWidth + 1) throw new Error('Welcome desktop overflow');
  if (!metrics.cardVisible || !metrics.alertVisible || metrics.buttonCount < 4) throw new Error('Welcome desktop incomplete');
  if (metrics.shortButtons.length) throw new Error('Welcome desktop has undersized actions');
  return metrics;
}" | tee "$OUT/welcome/desktop.metrics.log"
bash "$REGISTRATION_CLI" snapshot --filename="$OUT/welcome/desktop.accessibility.yml"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/welcome/desktop.png"

bash "$REGISTRATION_CLI" resize 390 844
bash "$REGISTRATION_CLI" reload
bash "$REGISTRATION_CLI" run-code "async (page) => {
  await page.waitForSelector('.welcome-card', { state: 'visible' });
  const metrics = await page.evaluate(() => {
    const rootRect = document.querySelector('.welcome-container')?.getBoundingClientRect();
    const cardRect = document.querySelector('.welcome-card')?.getBoundingClientRect();
    const buttons = Array.from(document.querySelectorAll('.welcome-card button')).filter((el) => el.getClientRects().length);
    return {
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      rootWidth: rootRect?.width ?? 0,
      cardWidth: cardRect?.width ?? 0,
      buttonCount: buttons.length,
      narrowButtons: buttons.filter((el) => el.getBoundingClientRect().width < (cardRect?.width ?? 0) * 0.75).map((el) => el.textContent?.trim()),
      shortButtons: buttons.filter((el) => el.getBoundingClientRect().height < 40).map((el) => el.textContent?.trim()),
    };
  });
  console.log(JSON.stringify(metrics));
  if (metrics.scrollWidth > metrics.viewportWidth + 1) throw new Error('Welcome mobile overflow');
  if (metrics.cardWidth < metrics.viewportWidth * 0.85) throw new Error('Welcome mobile card is too narrow');
  if (metrics.buttonCount < 4 || metrics.narrowButtons.length || metrics.shortButtons.length) throw new Error('Welcome mobile actions lost useful width or touch size');
  return metrics;
}" | tee "$OUT/welcome/mobile.metrics.log"
bash "$REGISTRATION_CLI" snapshot --filename="$OUT/welcome/mobile.accessibility.yml"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/welcome/mobile.png"

bash "$REGISTRATION_CLI" run-code "async (page) => {
  await page.goto('$BASE/register/finalizar-cadastro?reason=profile_incomplete');
  await page.waitForSelector('#nickname', { state: 'visible' });
}"
bash "$REGISTRATION_CLI" resize 1440 1000
bash "$REGISTRATION_CLI" run-code "async (page) => {
  await page.waitForFunction(() => document.querySelector('.completion-scene__photo img').currentSrc.endsWith('signup-profile-wide.webp'));
  await page.locator('.completion-scene__photo img').evaluate(photo => photo.decode());
  const metrics = await page.evaluate(() => {
    const formRect = document.querySelector('.form-container')?.getBoundingClientRect();
    const inputRect = document.querySelector('#nickname')?.getBoundingClientRect();
    const photoRect = document.querySelector('.completion-scene__photo')?.getBoundingClientRect();
    const headerRect = document.querySelector('app-navbar')?.getBoundingClientRect();
    return {
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      formWidth: formRect?.width ?? 0,
      firstInputWidth: inputRect?.width ?? 0,
      formLeft: formRect?.left ?? 0,
      photoWidth: photoRect?.width ?? 0,
      headerGap: Math.abs((photoRect?.top ?? 0) - (headerRect?.bottom ?? 0)),
      identityVisible: !!document.querySelector('#gender')?.getClientRects().length,
      submitVisible: !!document.querySelector('.completion-submit')?.getClientRects().length,
    };
  });
  console.log(JSON.stringify(metrics));
  if (metrics.scrollWidth > metrics.viewportWidth + 1) throw new Error('Profile completion desktop overflow');
  if (metrics.formLeft < metrics.viewportWidth * 0.5 || metrics.photoWidth < metrics.viewportWidth - 2 || metrics.headerGap > 2) throw new Error('Profile completion desktop layout has lost the full-width backdrop');
  if (metrics.identityVisible || metrics.submitVisible || metrics.formWidth < 320) throw new Error('Profile completion fields appeared before the nickname');
  return metrics;
}" | tee "$OUT/profile/desktop-initial.metrics.log"
bash "$REGISTRATION_CLI" snapshot --filename="$OUT/profile/desktop-initial.accessibility.yml"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/profile/desktop-initial.png"
bash "$REGISTRATION_CLI" run-code "async (page) => {
  const nickname = page.locator('#nickname');
  await nickname.fill('abc');
  await nickname.press('Tab');
  await page.waitForSelector('.tooltip-error', { state: 'visible' });
  const metrics = await page.evaluate(() => {
    const errors = Array.from(document.querySelectorAll('.tooltip-error')).filter((el) => el.getClientRects().length);
    const overlaps = [];
    for (const error of errors) {
      const owner = error.closest('.app-field');
      const next = owner?.nextElementSibling;
      if (!next) continue;
      if (error.getBoundingClientRect().bottom > next.getBoundingClientRect().top + 1) {
        overlaps.push(error.id);
      }
    }
    return {
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      visibleErrors: errors.length,
      accessibleErrors: errors.filter((el) => el.getAttribute('role') === 'alert' && el.getAttribute('aria-live') === 'polite').length,
      overlaps,
    };
  });
  console.log(JSON.stringify(metrics));
  if (metrics.scrollWidth > metrics.viewportWidth + 1) throw new Error('Profile completion desktop invalid overflow');
  if (metrics.visibleErrors !== 1 || metrics.accessibleErrors !== 1 || metrics.overlaps.length) throw new Error('Profile completion desktop invalid feedback regression');
  return metrics;
}" | tee "$OUT/profile/desktop-invalid.metrics.log"
bash "$REGISTRATION_CLI" snapshot --filename="$OUT/profile/desktop-invalid.accessibility.yml"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/profile/desktop-invalid.png"

# Cada captura começa em uma sessão independente do rascunho anterior.
bash "$REGISTRATION_CLI" close
bash "$REGISTRATION_CLI" open "$BASE/register/finalizar-cadastro?reason=profile_incomplete"
bash "$REGISTRATION_CLI" resize 390 844
bash "$REGISTRATION_CLI" run-code "async (page) => {
  await page.waitForSelector('#nickname', { state: 'visible' });
  await page.waitForFunction(() => document.querySelector('.completion-scene__photo img').currentSrc.includes('signup-profile-portrait'));
  await page.locator('.completion-scene__photo img').evaluate(photo => photo.decode());
  const metrics = await page.evaluate(() => {
    const formRect = document.querySelector('.form-container')?.getBoundingClientRect();
    const inputRect = document.querySelector('#nickname')?.getBoundingClientRect();
    return {
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      formWidth: formRect?.width ?? 0,
      firstInputWidth: inputRect?.width ?? 0,
      identityVisible: !!document.querySelector('#gender')?.getClientRects().length,
    };
  });
  console.log(JSON.stringify(metrics));
  if (metrics.scrollWidth > metrics.viewportWidth + 1) throw new Error('Profile completion mobile overflow');
  if (metrics.identityVisible || metrics.formWidth < metrics.viewportWidth * 0.85 || metrics.firstInputWidth < metrics.viewportWidth * 0.70) throw new Error('Profile completion mobile lost useful width');
  return metrics;
}" | tee "$OUT/profile/mobile-initial.metrics.log"
bash "$REGISTRATION_CLI" snapshot --filename="$OUT/profile/mobile-initial.accessibility.yml"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/profile/mobile-initial.png"
bash "$REGISTRATION_CLI" run-code "async (page) => {
  const nickname = page.locator('#nickname');
  await nickname.fill('abc');
  await nickname.press('Tab');
  await page.waitForSelector('.tooltip-error', { state: 'visible' });
  const metrics = await page.evaluate(() => {
    const errors = Array.from(document.querySelectorAll('.tooltip-error')).filter((el) => el.getClientRects().length);
    const formRect = document.querySelector('.form-container')?.getBoundingClientRect();
    const overlaps = [];
    for (const error of errors) {
      const owner = error.closest('.app-field');
      const next = owner?.nextElementSibling;
      if (!next) continue;
      if (error.getBoundingClientRect().bottom > next.getBoundingClientRect().top + 1) overlaps.push(error.id);
    }
    return {
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      formWidth: formRect?.width ?? 0,
      visibleErrors: errors.length,
      accessibleErrors: errors.filter((el) => el.getAttribute('role') === 'alert' && el.getAttribute('aria-live') === 'polite').length,
      outOfViewportErrors: errors.filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.left < -1 || rect.right > window.innerWidth + 1;
      }).map((el) => el.id),
      overlaps,
    };
  });
  console.log(JSON.stringify(metrics));
  if (metrics.scrollWidth > metrics.viewportWidth + 1) throw new Error('Profile completion mobile invalid overflow');
  if (metrics.formWidth < metrics.viewportWidth * 0.85) throw new Error('Profile completion mobile invalid card too narrow');
  if (metrics.visibleErrors !== 1 || metrics.accessibleErrors !== 1 || metrics.outOfViewportErrors.length || metrics.overlaps.length) throw new Error('Profile completion mobile invalid feedback regression');
  return metrics;
}" | tee "$OUT/profile/mobile-invalid.metrics.log"
bash "$REGISTRATION_CLI" snapshot --filename="$OUT/profile/mobile-invalid.accessibility.yml"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/profile/mobile-invalid.png"

bash "$REGISTRATION_CLI" run-code "async (page) => {
  const nickname = page.locator('#nickname');
  await nickname.fill('perfilnovo');
  await page.locator('#gender').waitFor({ state: 'visible' });
  await page.getByRole('heading', { name: 'perfilnovo, como você se identifica?' }).waitFor();
  if (!(await nickname.evaluate(input => document.activeElement === input))) throw new Error('Profile completion moved focus while typing');
  if (await page.locator('#estado').isVisible()) throw new Error('State appeared before profile identity');
  await page.locator('#gender').selectOption('homem');
  await page.locator('.form-container form').getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.getByRole('heading', { name: 'Quer acrescentar sua orientação?' }).waitFor();
  if (await page.locator('#nickname').isVisible()) throw new Error('Nickname did not collapse');
  if (await page.locator('#orientation').inputValue()) throw new Error('Optional orientation should start empty');
  await page.locator('#orientation').selectOption('assexual');
  const consent = page.getByRole('checkbox', { name: 'Mostrar minha orientação no perfil' });
  if (await consent.isChecked()) throw new Error('Orientation visibility should be opt-in');
  if ((await page.locator('.completion-preview').textContent()).includes('Assexual')) throw new Error('Preview exposed a private orientation');
  await consent.check();
  await page.locator('.completion-preview').getByText('perfilnovo · Homem · Assexual', { exact: true }).waitFor();
  await page.locator('#orientation').selectOption('');
  await page.getByRole('button', { name: 'Pular', exact: true }).click();
  await page.getByRole('heading', { name: 'Em que cidade você está?' }).waitFor();
  if (await page.locator('#municipio').isVisible()) throw new Error('Municipality appeared before state');
  await page.locator('#estado').selectOption('RJ');
  await page.locator('#municipio').selectOption('Rio de Janeiro');
  await page.locator('.form-container form').getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.locator('.completion-submit').waitFor({ state: 'visible' });
  if (await page.locator('#avatar').inputValue()) throw new Error('Optional photo should start empty');
}" | tee "$OUT/profile/mobile-ready.metrics.log"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/profile/mobile-ready.png"

bash "$REGISTRATION_CLI" resize 1080 1600
bash "$REGISTRATION_CLI" run-code "async (page) => {
  const photo = page.locator('.completion-scene__photo img');
  await photo.evaluate(image => image.decode());
  if (!(await photo.evaluate(image => image.currentSrc.includes('signup-profile-portrait')))) throw new Error('Tall profile viewport should use the portrait composition');
  const imageBox = await photo.boundingBox();
  const formBox = await page.locator('.form-container').boundingBox();
  if (!imageBox || !formBox || formBox.y < imageBox.y + imageBox.height - 24) throw new Error('Tall profile layout covers the portrait');
}" | tee "$OUT/profile/tall.metrics.log"
if grep -q '^### Error' "$OUT/profile/"*.metrics.log; then
  echo 'A validação visual do perfil encontrou erros.' >&2
  exit 1
fi
test -s "$OUT/profile/mobile-initial.png"
test -s "$OUT/profile/mobile-ready.png"

bash "$REGISTRATION_CLI" close
;;

terms)
set -euo pipefail
OUT="artifacts/${REGISTRATION_CONFIGURATION}/onboarding"
BASE="http://127.0.0.1:4200"
mkdir -p "$OUT/terms" "$OUT/adult"

bash "$REGISTRATION_CLI" open "$BASE/register/aceitar-termos"
bash "$REGISTRATION_CLI" resize 2048 756
bash "$REGISTRATION_CLI" run-code "async (page) => {
  await page.waitForSelector('.terms-acceptance__card', { state: 'visible' });
  const metrics = await page.evaluate(() => {
    const photo = getComputedStyle(document.querySelector('.terms-acceptance'));
    return {
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      links: document.querySelectorAll('.terms-acceptance__links a').length,
      checkboxVisible: !!document.querySelector('input[type=checkbox]')?.getClientRects().length,
      actions: document.querySelectorAll('.terms-acceptance__actions button').length,
      photoFramed: photo.backgroundImage.includes('signup-terms-masquerade.webp') &&
        photo.backgroundPositionY.split(',').at(-1).trim() === '0%',
    };
  });
  console.log(JSON.stringify(metrics));
  if (!metrics.photoFramed || metrics.scrollWidth > metrics.viewportWidth + 1) throw new Error('Terms desktop photo framing or overflow');
  if (metrics.links !== 2 || !metrics.checkboxVisible || metrics.actions !== 2) throw new Error('Terms desktop incomplete');
  return metrics;
}" | tee "$OUT/terms/desktop-initial.metrics.log"
bash "$REGISTRATION_CLI" snapshot --filename="$OUT/terms/desktop-initial.accessibility.yml"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/terms/desktop-initial.png"
bash "$REGISTRATION_CLI" click ".terms-acceptance__button--primary"
bash "$REGISTRATION_CLI" run-code "async (page) => {
  await page.waitForSelector('#terms-confirmation-error.terms-acceptance__error', { state: 'visible' });
  const metrics = await page.evaluate(() => {
    const error = document.querySelector('#terms-confirmation-error.terms-acceptance__error');
    return {
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      role: error?.getAttribute('role'),
      errorVisible: !!error?.getClientRects().length,
    };
  });
  console.log(JSON.stringify(metrics));
  if (metrics.scrollWidth > metrics.viewportWidth + 1 || !metrics.errorVisible || metrics.role !== 'alert') throw new Error('Terms desktop invalid feedback regression');
  return metrics;
}" | tee "$OUT/terms/desktop-invalid.metrics.log"
bash "$REGISTRATION_CLI" snapshot --filename="$OUT/terms/desktop-invalid.accessibility.yml"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/terms/desktop-invalid.png"

bash "$REGISTRATION_CLI" resize 390 844
bash "$REGISTRATION_CLI" run-code "async (page) => {
  await page.goto('$BASE/register/aceitar-termos');
  await page.waitForSelector('.terms-acceptance__card', { state: 'visible' });
  const metrics = await page.evaluate(() => {
    const cardRect = document.querySelector('.terms-acceptance__card')?.getBoundingClientRect();
    const buttons = Array.from(document.querySelectorAll('.terms-acceptance__actions button'));
    return {
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      cardWidth: cardRect?.width ?? 0,
      shortButtons: buttons.filter((el) => el.getBoundingClientRect().height < 44).map((el) => el.textContent?.trim()),
    };
  });
  console.log(JSON.stringify(metrics));
  if (metrics.scrollWidth > metrics.viewportWidth + 1) throw new Error('Terms mobile overflow');
  if (metrics.cardWidth < metrics.viewportWidth * 0.85 || metrics.shortButtons.length) throw new Error('Terms mobile lost useful width or touch size');
  return metrics;
}" | tee "$OUT/terms/mobile-initial.metrics.log"
bash "$REGISTRATION_CLI" snapshot --filename="$OUT/terms/mobile-initial.accessibility.yml"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/terms/mobile-initial.png"
bash "$REGISTRATION_CLI" click ".terms-acceptance__button--primary"
bash "$REGISTRATION_CLI" run-code "async (page) => {
  await page.waitForSelector('#terms-confirmation-error.terms-acceptance__error', { state: 'visible' });
  const metrics = await page.evaluate(() => {
    const error = document.querySelector('#terms-confirmation-error.terms-acceptance__error');
    const rect = error?.getBoundingClientRect();
    return {
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      role: error?.getAttribute('role'),
      escaped: !!rect && (rect.left < -1 || rect.right > window.innerWidth + 1),
    };
  });
  console.log(JSON.stringify(metrics));
  if (metrics.scrollWidth > metrics.viewportWidth + 1 || metrics.role !== 'alert' || metrics.escaped) throw new Error('Terms mobile invalid feedback regression');
  return metrics;
}" | tee "$OUT/terms/mobile-invalid.metrics.log"
bash "$REGISTRATION_CLI" snapshot --filename="$OUT/terms/mobile-invalid.accessibility.yml"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/terms/mobile-invalid.png"

# Compatibilidade: a URL anterior deve redirecionar sem exibir o formulário removido.
bash "$REGISTRATION_CLI" resize 1440 1000
bash "$REGISTRATION_CLI" run-code "async (page) => {
  await page.goto('$BASE/adulto/confirmar');
  await page.waitForURL((url) => !url.pathname.startsWith('/adulto/confirmar'), { timeout: 15000 });
  const metrics = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    finalPath: window.location.pathname,
    removedFormVisible: !!document.querySelector('.adult-consent__card')?.getClientRects().length,
  }));
  console.log(JSON.stringify(metrics));
  if (metrics.scrollWidth > metrics.viewportWidth + 1) throw new Error('Legacy redirect desktop overflow');
  if (metrics.finalPath.startsWith('/adulto/confirmar') || metrics.removedFormVisible) throw new Error('Legacy adult confirmation route is still active on desktop');
  return metrics;
}" | tee "$OUT/adult/desktop-legacy-redirect.metrics.log"
bash "$REGISTRATION_CLI" snapshot --filename="$OUT/adult/desktop-legacy-redirect.accessibility.yml"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/adult/desktop-legacy-redirect.png"

bash "$REGISTRATION_CLI" resize 390 844
bash "$REGISTRATION_CLI" run-code "async (page) => {
  await page.goto('$BASE/adulto/confirmar');
  await page.waitForURL((url) => !url.pathname.startsWith('/adulto/confirmar'), { timeout: 15000 });
  const metrics = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    finalPath: window.location.pathname,
    removedFormVisible: !!document.querySelector('.adult-consent__card')?.getClientRects().length,
  }));
  console.log(JSON.stringify(metrics));
  if (metrics.scrollWidth > metrics.viewportWidth + 1) throw new Error('Legacy redirect mobile overflow');
  if (metrics.finalPath.startsWith('/adulto/confirmar') || metrics.removedFormVisible) throw new Error('Legacy adult confirmation route is still active on mobile');
  return metrics;
}" | tee "$OUT/adult/mobile-legacy-redirect.metrics.log"
bash "$REGISTRATION_CLI" snapshot --filename="$OUT/adult/mobile-legacy-redirect.accessibility.yml"
bash "$REGISTRATION_CLI" screenshot --full-page --filename="$OUT/adult/mobile-legacy-redirect.png"

bash "$REGISTRATION_CLI" console error > "$OUT/browser-console-errors.log" || true
bash "$REGISTRATION_CLI" close
;;

journey)
set -euo pipefail
OUT="artifacts/${REGISTRATION_CONFIGURATION}/public-journey"
mkdir -p "$OUT"
bash "$REGISTRATION_CLI" open "http://127.0.0.1:4200/login"
CHECK_JOURNEY=$(cat <<'PLAYWRIGHT'
async (page) => {
  const base = 'http://127.0.0.1:4200';
  const out = 'artifacts/__REGISTRATION_CONFIGURATION__/public-journey';
  const waitPublicNavigation = async () => {
    await page.locator('app-navbar[data-navigation-settled="true"]').waitFor({ state: 'visible', timeout: 10000 });
  };
  const route = async path => {
    await page.waitForURL(url => url.pathname === path);
    // URL globals are only available in the browser context of the certification runner.
    const integrated = path === '/register' &&
      await page.evaluate(() => location.search === '?apresentacao=1');
    // The URL can change before Angular finishes activating the destination.
    // Legal routes are outside LayoutShell and recreate it on return.
    const surface = {
      '/inicio': 'app-public-home #home-title',
      '/login': '.login-layout .form-container',
      '/register': '.signup-layout .form-container',
      '/register/enviar-link': '.signup-layout .form-container',
    }[path];
    if (surface) {
      try {
        // A mudança da URL precede a desmontagem da superfície anterior.
        // Não escolher uma das instâncias: exigir cardinalidade canônica e
        // ausência do login de apresentação antes de certificar /inicio.
        await page.waitForFunction(({ path, surface, integrated }) => {
          if (document.querySelectorAll(surface).length !== 1) return false;
          if (document.querySelectorAll('app-navbar[data-navigation-settled="true"] .navbar-brand app-logo').length !== 1) return false;
          const expected = path === '/inicio' ? 'app-public-home' :
            path === '/login' ? 'app-login-component' : 'app-register';
          return ['app-public-home', 'app-login-component', 'app-register'].every(selector =>
            document.querySelectorAll(selector).length === (selector === expected || (integrated && selector === 'app-public-home') ? 1 : 0)) &&
            !document.querySelector('dialog.public-login-dialog') &&
            document.querySelectorAll('.public-footer').length === 1 &&
            document.querySelectorAll('app-root > app-footer .public-footer').length === 1;
        }, { path, surface, integrated }, { timeout: 10000 });
        await page.locator(surface).waitFor({ state: 'visible' });
        await page.locator('app-navbar .navbar-brand app-logo').waitFor({ state: 'visible' });
      } catch (error) {
        const state = await page.evaluate(() => ({
          path: location.pathname,
          homes: document.querySelectorAll('app-public-home').length,
          homeTitles: document.querySelectorAll('#home-title').length,
          logins: document.querySelectorAll('app-login-component').length,
          registrations: document.querySelectorAll('app-register').length,
          dialogs: document.querySelectorAll('dialog.public-login-dialog').length,
          navbars: document.querySelectorAll('app-navbar').length,
          navigationSettled: document.querySelector('app-navbar')?.getAttribute('data-navigation-settled'),
          footers: document.querySelectorAll('.public-footer').length,
          focus: document.activeElement?.tagName,
        }));
        await page.screenshot({ path: out + '/route-transition-failure.png', fullPage: true });
        throw new Error('Public route did not settle: ' + JSON.stringify({ expected: path, state }) + '; ' + error.message);
      }
    }
  };
  const integratedRegisterHref = '/register?apresentacao=1';
  const checkIntegratedRegister = async (link, width, mode, returnToPresentation = true) => {
    if (await link.getAttribute('href') !== integratedRegisterHref) {
      throw new Error('Public signup must link to the integrated presentation');
    }
    await link.click();
    await page.waitForURL(url => url.pathname + url.search === integratedRegisterHref);
    await page.locator('app-register app-public-home .home-registration .form-container').waitFor({ state: 'visible' });
    await route('/register');
    await waitPublicNavigation();
    const state = await page.evaluate(() => ({
      registrations: document.querySelectorAll('app-register').length,
      homes: document.querySelectorAll('app-public-home').length,
      forms: document.querySelectorAll('app-register form').length,
      photos: document.querySelectorAll('app-public-home .home-picture').length,
      duplicatePhotos: document.querySelectorAll('.signup-image').length,
      navbars: document.querySelectorAll('app-navbar').length,
      footers: document.querySelectorAll('.public-footer').length,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      control: document.querySelector('app-register input.app-control')?.getBoundingClientRect().height,
      submit: document.querySelector('app-register button[type=submit]')?.getBoundingClientRect().height,
    }));
    if (state.registrations !== 1 || state.homes !== 1 || state.forms !== 1 ||
        state.photos !== 1 || state.duplicatePhotos !== 0 || state.navbars !== 1 ||
        state.footers !== 1 || state.overflow || !(state.control >= 44) || !(state.submit >= 44)) {
      throw new Error('Integrated public registration failed: ' + JSON.stringify({ width, mode, state }));
    }
    await page.screenshot({ path: out + '/' + width + '-' + mode + '-integrated-register.png', fullPage: true });
    if (returnToPresentation) {
      await page.getByRole('link', { name: 'Voltar à apresentação', exact: true }).click();
      await route('/inicio');
      await page.waitForFunction(() => document.activeElement?.matches('.home-actions a[href="/register?apresentacao=1"]'));
    }
  };
  const clickLink = async (scope, name, path) => {
    await scope.getByRole('link', { name, exact: true }).click();
    await route(path);
  };
  const followAuthLink = async (scope, label, href) => {
    const link = scope.getByRole('link', { name: label, exact: true });
    await link.waitFor({ state: 'visible' });
    const actual = await link.getAttribute('href');
    if (actual !== href) throw new Error('Unexpected public authentication destination: ' + JSON.stringify({ label, href, actual }));
    await link.click();
    await page.waitForURL(url => url.pathname + url.search + url.hash === href);
    await route(href.split('?')[0]);
  };
  const signupLoginHref = '__REGISTRATION_CONFIGURATION__' === 'dev-emu' ? '/login?retomarCadastro=1' : '/login';
  const footer = () => page.locator('.public-footer');
  const footerSignature = async () => {
    if (await footer().count() !== 1 || await page.locator('app-root > app-footer .public-footer').count() !== 1) {
      throw new Error('Public footer must be mounted exactly once by the root');
    }
    return footer().evaluate(el => {
      const docs = Array.from(el.querySelectorAll('nav.legal-top a'), link => new URL(link.href).pathname);
      const expected = ['/politica-de-privacidade', '/termos-e-condicoes', '/politica-de-cookies', '/solicitar-retirada-de-conteudo'];
      if (JSON.stringify(docs) !== JSON.stringify(expected) ||
          el.querySelector('app-navigation-footer, .public-footer--compact, a[href="/login"], a[href="/register"], a[href="/inicio"]') ||
          !el.querySelector('app-contact-footer') || !el.querySelector('app-copyright-footer') ||
          !el.textContent.includes('Todos os direitos reservados.')) {
        throw new Error('Public footer composition is not institutional: ' + el.textContent);
      }
      const style = getComputedStyle(el);
      const foreground = style.color;
      const background = style.backgroundColor;
      const luminance = value => {
        const channels = value.match(/^rgba?\((\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)(?:,\s*1)?\)$/);
        if (!channels) throw new Error('Unexpected institutional color: ' + value);
        const linear = channels.slice(1, 4).map(channel => {
          const n = Number(channel) / 255;
          return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
        });
        return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
      };
      const ratio = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) /
        (Math.min(luminance(a), luminance(b)) + 0.05);
      const textElements = Array.from(el.querySelectorAll('a, app-copyright-footer small'));
      if (!textElements.length || textElements.some(node => {
        const color = getComputedStyle(node).color;
        return color !== foreground || ratio(color, background) < 4.5;
      })) {
        throw new Error('Institutional footer text must share a readable foreground: ' +
          JSON.stringify({ foreground, background, colors: textElements.map(node => getComputedStyle(node).color) }));
      }
      return {
        docs,
        text: el.textContent.replace(/\s+/g, ' ').trim(),
        background: style.backgroundColor,
        color: style.color,
        copyrightColor: getComputedStyle(el.querySelector('app-copyright-footer small')).color,
        contrastRatio: ratio(foreground, background),
        gap: style.gap,
        padding: style.padding,
        border: style.borderBlockStart,
        links: Array.from(el.querySelectorAll('a'), link => ({
          color: getComputedStyle(link).color,
          size: getComputedStyle(link).fontSize,
          height: getComputedStyle(link).minBlockSize,
          transition: getComputedStyle(link).transitionProperty,
        })),
      };
    });
  };
  const assertFooter = async expected => {
    const actual = await footerSignature();
    if (JSON.stringify(expected) !== JSON.stringify(actual)) throw new Error('Public footer differs: ' + JSON.stringify({ expected, actual }));
  };
  const login = () => page.locator('.login-layout');
  const signup = () => page.locator('.signup-layout');
  // Every mobile menu operation completes only when the button, host and
  // conditional panel agree. A click finishing does not imply Angular has
  // rendered its state change. Never retry a failed activation or force clicks.
  const setMobileMenu = async (open, context) => {
    await waitPublicNavigation();
    const navbar = page.locator('app-navbar');
    const toggle = navbar.locator('.account-mobile-toggle');
    await toggle.waitFor({ state: 'visible' });
    const snapshot = () => navbar.evaluate(node => ({
      expanded: node.querySelector('.account-mobile-toggle')?.getAttribute('aria-expanded'),
      hostOpen: node.getAttribute('data-mobile-menu-open'),
      panels: node.querySelectorAll('#navbar-mobile-panel').length,
      navigation: node.getAttribute('data-navigation-settled'),
      viewport: innerWidth,
      scrollY,
      theme: document.documentElement.getAttribute('data-theme'),
      contrast: document.documentElement.getAttribute('data-hc'),
    }));
    const before = await snapshot();
    if (!['true', 'false'].includes(before.expanded) ||
        before.hostOpen !== (before.expanded === 'true' ? 'true' : null) ||
        before.panels !== (before.expanded === 'true' ? 1 : 0)) {
      throw new Error('Mobile menu started in an inconsistent state: ' + JSON.stringify({ context, before }));
    }
    try {
      if (before.expanded !== String(open)) await toggle.click();
      await page.waitForFunction(open => {
        const navbar = document.querySelector('app-navbar');
        const toggle = navbar?.querySelector('.account-mobile-toggle');
        return navbar?.getAttribute('data-navigation-settled') === 'true' &&
          toggle?.getAttribute('aria-expanded') === String(open) &&
          navbar.getAttribute('data-mobile-menu-open') === (open ? 'true' : null) &&
          navbar.querySelectorAll('#navbar-mobile-panel').length === (open ? 1 : 0);
      }, open, { timeout: 10000 });
      await navbar.locator('#navbar-mobile-panel').waitFor({ state: open ? 'visible' : 'detached', timeout: 10000 });
    } catch (error) {
      throw new Error('Mobile menu did not settle: ' + JSON.stringify({
        context, requested: open, before, after: await snapshot(), path: page.url(),
      }) + '; ' + error.message);
    }
  };
  const setTheme = async (dark, contrast, mobile) => {
    await waitPublicNavigation();
    const navbar = page.locator('app-navbar');
    const state = await page.evaluate(() => ({
      dark: document.documentElement.classList.contains('dark-mode'),
      contrast: document.documentElement.classList.contains('high-contrast'),
    }));
    if (state.dark !== dark || state.contrast !== contrast) {
      if (mobile) await setMobileMenu(true, 'appearance-open');
      const scope = mobile ? navbar.locator('#navbar-mobile-panel') : navbar.locator('.navbar-menu');
      if (state.dark !== dark) {
        await scope.getByRole('button', { name: dark ? 'Usar modo escuro' : 'Usar modo claro', exact: true }).click();
        // The opposite label confirms the Angular view caught up with the
        // synchronous root class mutation, not only that the click returned.
        await scope.getByRole('button', { name: dark ? 'Usar modo claro' : 'Usar modo escuro', exact: true }).waitFor({ state: 'visible' });
      }
      if (state.contrast !== contrast) {
        await scope.getByRole('button', { name: contrast ? 'Ativar alto contraste' : 'Desativar alto contraste', exact: true }).click();
        await scope.getByRole('button', { name: contrast ? 'Desativar alto contraste' : 'Ativar alto contraste', exact: true }).waitFor({ state: 'visible' });
      }
    }
    // Also normalize the menu when the desired appearance was already set.
    if (mobile) await setMobileMenu(false, 'appearance-close');
    await page.waitForFunction(([dark, contrast]) =>
      document.documentElement.classList.contains('dark-mode') === dark &&
      document.documentElement.classList.contains('high-contrast') === contrast, [dark, contrast]);
  };
  const metrics = async layout => {
    await layout.locator('.form-container').waitFor();
    return layout.locator('.form-container').evaluate(card => {
      const control = card.querySelector('input.app-control');
      const submit = card.querySelector('button[type=submit]');
      if (!control || !submit) throw new Error('Missing form controls');
      const style = (el, keys) => Object.fromEntries(keys.map(key => [key, getComputedStyle(el)[key]]));
      return {
        card: style(card, ['backgroundColor', 'backgroundImage', 'borderRadius', 'paddingTop', 'paddingRight', 'colorScheme']),
        control: style(control, ['height', 'borderRadius', 'fontFamily', 'fontSize', 'color']),
        submit: style(submit, ['height', 'borderRadius', 'fontFamily', 'fontSize']),
        width: card.getBoundingClientRect().width,
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      };
    });
  };
  const checkHeader = async (path, mobile, expectedLogin, expectedBrand) => {
    await route(path);
    const navbar = page.locator('app-navbar');
    const readHeader = () => page.evaluate(() => ({
      path: location.pathname,
      shell: document.querySelector('.auth-shell')?.getAttribute('data-shell-mode'),
      navbars: document.querySelectorAll('app-navbar').length,
      brands: Array.from(document.querySelectorAll('app-navbar .navbar-brand'), node => ({
        tag: node.tagName, href: node.getAttribute('href'),
      })),
      desktopLinks: Array.from(document.querySelectorAll('app-navbar .navbar-menu a'), link => link.getAttribute('href')),
      mobileLinks: Array.from(document.querySelectorAll('app-navbar #navbar-mobile-panel a'), link => link.getAttribute('href')),
      mobileOpen: document.querySelector('app-navbar')?.getAttribute('data-mobile-menu-open'),
      navigationSettled: document.querySelector('app-navbar')?.getAttribute('data-navigation-settled'),
      viewport: innerWidth,
      mobileBreakpoint: matchMedia('(max-width: 860px)').matches,
      toggleExpanded: document.querySelector('app-navbar .account-mobile-toggle')?.getAttribute('aria-expanded'),
      panelPresent: !!document.querySelector('app-navbar #navbar-mobile-panel'),
    }));
    try {
      // Bounded condition-based assertion, not a fixed sleep: the exact
      // contract must become true after Angular has mounted the surface.
      await page.waitForFunction(({ expectedLogin, expectedBrand }) => {
        const navbars = document.querySelectorAll('app-navbar');
        if (navbars.length !== 1 || navbars[0].getAttribute('data-navigation-settled') !== 'true') return false;
        const brands = navbars[0].querySelectorAll('.navbar-brand');
        if (brands.length !== 1) return false;
        const brand = brands[0];
        if (expectedBrand
            ? brand.tagName !== 'A' || brand.getAttribute('href') !== '/inicio'
            : brand.tagName !== 'SPAN' || brand.hasAttribute('href')) return false;
        const links = Array.from(navbars[0].querySelectorAll('.navbar-menu a'), link => link.getAttribute('href'));
        return JSON.stringify(links) === JSON.stringify(expectedLogin ? ['/login?apresentacao=1'] : []);
      }, { expectedLogin, expectedBrand }, { timeout: 10000 });
      if (mobile) {
        await setMobileMenu(true, 'header-open:' + path);
        // Observe the open state and its links in the same DOM snapshot,
        // so a disappearing panel cannot be mistaken for an empty menu.
        const opened = await readHeader();
        if (opened.mobileOpen !== 'true' || opened.toggleExpanded !== 'true' || !opened.panelPresent) {
          throw new Error('Mobile panel closed after activation: ' + JSON.stringify(opened));
        }
        const links = opened.mobileLinks;
        if (JSON.stringify(links) !== JSON.stringify(expectedLogin ? ['/login?apresentacao=1'] : [])) {
          throw new Error('Redundant or missing mobile header link');
        }
        await setMobileMenu(false, 'header-close:' + path);
      }
    } catch (error) {
      const state = await readHeader();
      await page.screenshot({ path: out + '/header-failure.png', fullPage: true });
      throw new Error('Public header contract failed: ' + JSON.stringify({ path, mobile, expectedLogin, expectedBrand, state }) + '; ' + error.message);
    }
  };
  const checkModal = async (width, mode, first, exerciseRecovery, returnFocus, closeWithEscape) => {
    await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('apresentacao') === '1');
    const dialog = page.locator('dialog.public-login-dialog');
    await page.waitForFunction(() => document.querySelector('dialog.public-login-dialog')?.matches(':modal') === true);
    await dialog.locator('.form-container').waitFor({ state: 'visible' });
    const state = await page.evaluate(() => {
      const dialog = document.querySelector('dialog.public-login-dialog');
      const form = dialog.querySelector('.form-container');
      const rect = form.getBoundingClientRect();
      return {
        home: document.querySelectorAll('app-public-home').length,
        forms: document.querySelectorAll('.login-layout form.form').length,
        emails: dialog.querySelectorAll('input[formcontrolname="email"]').length,
        passwords: dialog.querySelectorAll('input[formcontrolname="password"]').length,
        footers: document.querySelectorAll('.public-footer').length,
        backdrops: document.querySelectorAll('.login-backdrop').length,
        modal: dialog.matches(':modal'),
        width: rect.width,
        left: rect.left,
        right: rect.right,
        viewport: innerWidth,
        focusInside: dialog.contains(document.activeElement),
      };
    });
    if (state.home !== 1 || state.forms !== 1 || state.emails !== 1 || state.passwords !== 1 ||
        state.footers !== 1 || state.backdrops !== 0 ||
        !state.modal || !state.focusInside || state.left < -1 || state.right > state.viewport + 1 || state.width <= 0) {
      throw new Error('Presentation login did not reuse the single accessible modal surface: ' + JSON.stringify(state));
    }
    // The native dialog and its layout wrapper must not paint a second
    // rectangular surface behind the rounded card, including high contrast.
    // Check computed values rather than masking the corners with overflow.
    const surfaces = await dialog.evaluate(element => {
      const layout = element.querySelector('.login-layout--modal');
      const card = layout.querySelector('.form-container');
      const dialogStyle = getComputedStyle(element);
      const layoutStyle = getComputedStyle(layout);
      const cardStyle = getComputedStyle(card);
      const rect = node => node.getBoundingClientRect().toJSON();
      return {
        contrast: document.documentElement.classList.contains('high-contrast'),
        dialogBackground: dialogStyle.backgroundColor,
        dialogImage: dialogStyle.backgroundImage,
        layoutBackground: layoutStyle.backgroundColor,
        layoutImage: layoutStyle.backgroundImage,
        cardBackground: cardStyle.backgroundColor,
        cardRadius: parseFloat(cardStyle.borderTopLeftRadius),
        card: rect(card),
        layout: rect(layout),
      };
    });
    const transparent = 'rgba(0, 0, 0, 0)';
    if (surfaces.dialogBackground !== transparent || surfaces.dialogImage !== 'none' ||
        surfaces.layoutBackground !== transparent || surfaces.layoutImage !== 'none' ||
        !(surfaces.cardRadius > 0) ||
        (surfaces.contrast && surfaces.cardBackground === transparent) ||
        surfaces.card.left < surfaces.layout.left - 1 || surfaces.card.right > surfaces.layout.right + 1) {
      await page.screenshot({ path: out + '/' + width + '-' + mode + '-modal-surface-failure.png', fullPage: false });
      throw new Error('Login modal has a redundant or invalid painted surface: ' + JSON.stringify({ width, mode, surfaces }));
    }
    const modalMetrics = await metrics(login());
    if (modalMetrics.overflow || JSON.stringify(first.card) !== JSON.stringify(modalMetrics.card) ||
        JSON.stringify(first.control) !== JSON.stringify(modalMetrics.control) ||
        JSON.stringify(first.submit) !== JSON.stringify(modalMetrics.submit)) {
      throw new Error('Modal changed canonical login controls: ' + JSON.stringify({ first, modalMetrics }));
    }
    const assertFocusCycle = async (scope, label, steps) => {
      for (const key of ['Tab', 'Shift+Tab']) {
        const trace = [];
        for (let index = 0; index < steps; index++) {
          await page.keyboard.press(key);
          const focus = await scope.evaluate(el => {
            const active = document.activeElement;
            return {
              inside: el.contains(active),
              tag: active?.tagName,
              id: active?.id,
              className: active?.getAttribute('class'),
            };
          });
          trace.push(focus);
          if (!focus.inside) {
            await page.screenshot({ path: out + '/' + width + '-' + mode + '-focus-failure.png', fullPage: false });
            throw new Error('Keyboard focus escaped ' + label + ': ' + JSON.stringify({ key, index, trace }));
          }
        }
        if (new Set(trace.map(item => JSON.stringify(item))).size < 2) {
          throw new Error('Keyboard focus did not traverse ' + label + ': ' + JSON.stringify({ key, trace }));
        }
      }
    };
    await assertFocusCycle(dialog.locator('.form-container'), 'login modal', 12);
    if (exerciseRecovery) {
      const forgot = dialog.getByRole('button', { name: 'Abrir recuperação de senha' });
      await forgot.click();
      const recovery = dialog.locator('app-email-input-modal [role="dialog"]');
      await recovery.waitFor({ state: 'visible' });
      await page.waitForFunction(() => document.querySelector('dialog .form-container')?.inert === true);
      await page.waitForFunction(() => document.activeElement?.id === 'password-recovery-email');
      await assertFocusCycle(recovery, 'password recovery', 8);
      await page.keyboard.press('Escape');
      await recovery.waitFor({ state: 'detached' });
      await page.waitForFunction(() => document.querySelector('dialog.public-login-dialog')?.matches(':modal') &&
        !document.querySelector('dialog .form-container')?.inert &&
        document.activeElement?.classList.contains('forgot-password'));
      await assertFocusCycle(dialog.locator('.form-container'), 'restored login modal', 12);
    }
    // Dialog is viewport-fixed; capture the actual viewport, not a stitched
    // full-document image that can repeat fixed content during capture.
    await page.screenshot({ path: out + '/' + width + '-' + mode + '-login-modal.png', fullPage: false });
    if (closeWithEscape) await page.keyboard.press('Escape');
    else await dialog.getByRole('button', { name: 'Fechar janela de entrada' }).click();
    await route('/inicio');
    await dialog.waitFor({ state: 'detached' });
    await page.waitForFunction(selector => document.activeElement?.matches(selector), returnFocus, { timeout: 10000 });
  };
  const docs = [
    ['Termos e Condições', '/termos-e-condicoes', 'Fechar', 'button'],
    ['Política de Privacidade', '/politica-de-privacidade', 'Voltar', 'link'],
    ['Política de Cookies', '/politica-de-cookies', 'Voltar', 'link'],
    ['Solicitar retirada de conteúdo', '/solicitar-retirada-de-conteudo', 'Voltar', 'link'],
  ];
  const checkDocs = async origin => {
    for (const [label, path, back, role] of docs) {
      await clickLink(footer(), label, path);
      const legalOrigin = await page.evaluate(() => new URLSearchParams(location.search).get('retorno'));
      if (legalOrigin !== origin) throw new Error('Wrong legal origin: ' + page.url());
      await footerSignature();
      await page.getByRole(role, { name: back, exact: true }).click();
      await route(origin);
    }
  };
  for (const [width, height] of [[1440, 1000], [390, 844]]) {
    const mobile = width === 390;
    await page.setViewportSize({ width, height });
    await page.goto(base + '/');
    await page.waitForURL(url => url.pathname + url.search + url.hash === '/inicio');
    await route('/inicio');
    await checkHeader('/inicio', mobile, true, false);
    await footerSignature();
    for (const [dark, contrast] of [[false, false], [true, false], [false, true], [true, true]]) {
      const mode = (dark ? 'dark' : 'light') + (contrast ? '-contrast' : '');
      await page.goto(base + '/login');
      await login().locator('.form-container').waitFor();
      await setTheme(dark, contrast, mobile);
      const first = await metrics(login());
      const canonicalFooter = await footerSignature();
      await checkHeader('/login', mobile, false, true);
      await page.screenshot({ path: out + '/' + width + '-' + mode + '-login.png', fullPage: true });
      if (!dark && !contrast) {
        await checkDocs('/login');
        // Authentication actions now live only in the page and header, never the footer.
        const navbar = page.locator('app-navbar');
        await checkHeader('/login', mobile, false, true);
        await navbar.locator('a.navbar-brand').click();
        await route('/inicio');
        await checkHeader('/inicio', mobile, true, false);
        if (mobile) await setMobileMenu(true, 'header-login');
        await (mobile ? navbar.locator('#navbar-mobile-panel') : navbar.locator('.navbar-menu')).getByRole('link', { name: 'Entrar', exact: true }).click();
        await checkModal(width, mode + '-header', first, true,
          mobile ? 'app-navbar .account-mobile-toggle' : 'app-navbar .navbar-menu a[data-public-login]', true);
        await checkHeader('/inicio', mobile, true, false);
        // O cadastro voluntário deve sair do modal para a apresentação integrada,
        // sem deixar o diálogo, o login ou uma segunda superfície montados.
        await page.locator('.home-actions').getByRole('link', { name: 'Já tenho cadastro', exact: true }).click();
        await page.waitForURL(url => url.pathname === '/login' && url.search === '?apresentacao=1');
        const dialog = page.locator('dialog.public-login-dialog');
        await page.waitForFunction(() => document.querySelector('dialog.public-login-dialog')?.matches(':modal') === true);
        await checkIntegratedRegister(dialog.getByRole('link', { name: 'Cadastre-se', exact: true }), width, mode + '-modal', false);
        await checkHeader('/register', mobile, false, true);
        await assertFooter(canonicalFooter);
        await followAuthLink(signup().locator('.login-redirect'), 'Entrar', signupLoginHref);
        if ('__REGISTRATION_CONFIGURATION__' === 'dev-emu') {
          await followAuthLink(login(), 'Receber novo link', '/register/enviar-link');
          await page.getByRole('heading', { name: 'Retome pelo e-mail', exact: true }).waitFor();
          await checkHeader('/register/enviar-link', mobile, false, true);
          await assertFooter(canonicalFooter);
        } else if (await login().getByRole('link', { name: 'Receber novo link', exact: true }).count()) {
          throw new Error('Disabled email-link signup exposed a recovery link');
        }
        await page.goto(base + '/inicio');
        await checkHeader('/inicio', mobile, true, false);
        await checkIntegratedRegister(page.locator('.home-final a[href="/register?apresentacao=1"]'), width, mode + '-final');
        await page.goto(base + '/register');
        await route('/register');
        await checkHeader('/register', mobile, false, true);
        await followAuthLink(signup().locator('.login-redirect'), 'Entrar', signupLoginHref);
        await page.goto(base + '/login');
        await login().locator('.form-container').waitFor();
        await setTheme(dark, contrast, mobile);
      }
      await followAuthLink(login(), 'Cadastre-se', '/inicio');
      await page.locator('#home-title').waitFor();
      await checkHeader('/inicio', mobile, true, false);
      await assertFooter(canonicalFooter);
      await page.screenshot({ path: out + '/' + width + '-' + mode + '-home.png', fullPage: true });
      if (!dark && !contrast) await checkDocs('/inicio');
      await page.locator('.home-actions').getByRole('link', { name: 'Já tenho cadastro', exact: true }).click();
      await checkModal(width, mode, first, false, '.home-actions a[href="/login?apresentacao=1"]', false);
      await checkHeader('/inicio', mobile, true, false);
      await assertFooter(canonicalFooter);
      await checkIntegratedRegister(page.locator('.home-actions').getByRole('link', { name: 'Criar minha conta', exact: true }), width, mode);
      await page.goto(base + '/register');
      await route('/register');
      const second = await metrics(signup());
      await checkHeader('/register', mobile, false, true);
      await assertFooter(canonicalFooter);
      await page.screenshot({ path: out + '/' + width + '-' + mode + '-register.png', fullPage: true });
      // Only the intentional mobile ambient palette may differ. Preserve
      // all dimensions, typography, and the full desktop/contrast contract.
      const ambientSignup = mobile && !contrast;
      const geometry = ({ card, control, submit }) => ({
        card: { borderRadius: card.borderRadius, paddingTop: card.paddingTop, paddingRight: card.paddingRight },
        control: { height: control.height, borderRadius: control.borderRadius, fontFamily: control.fontFamily, fontSize: control.fontSize },
        submit,
      });
      const comparable = ambientSignup
        ? JSON.stringify(geometry(first)) === JSON.stringify(geometry(second))
        : JSON.stringify(first.card) === JSON.stringify(second.card) &&
          JSON.stringify(first.control) === JSON.stringify(second.control) &&
          JSON.stringify(first.submit) === JSON.stringify(second.submit);
      if (first.overflow || second.overflow || Math.abs(first.width - second.width) > 2 || !comparable) {
        throw new Error('Public forms diverge: ' + JSON.stringify({ width, mode, first, second }));
      }
      if (ambientSignup) {
        const palette = await signup().locator('.form-container').evaluate(card => {
          const submit = card.querySelector('button[type=submit]');
          const input = card.querySelector('input.app-control');
          const token = name => {
            const probe = document.createElement('span');
            probe.style.color = 'var(' + name + ')';
            card.append(probe);
            const color = getComputedStyle(probe).color;
            probe.remove();
            return color;
          };
          return {
            card: getComputedStyle(card).backgroundColor === token('--public-presentation-card-dark'),
            text: getComputedStyle(card).color === token('--public-presentation-text'),
            submit: getComputedStyle(submit).backgroundColor === token('--public-presentation-accent') &&
              getComputedStyle(submit).color === token('--public-presentation-on-accent'),
            fields: getComputedStyle(input).color === token(document.documentElement.classList.contains('dark-mode')
              ? '--public-presentation-text' : '--public-form-light-text'),
          };
        });
        if (Object.values(palette).some(value => !value)) {
          throw new Error('Mobile signup ambient palette failed: ' + JSON.stringify({ mode, palette }));
        }
      }
      if (!dark && !contrast) await checkDocs('/register');
      await followAuthLink(signup().locator('.login-redirect'), 'Entrar', signupLoginHref);
    }
  }
  // Narrow/short devices exercise the public entry separately from the
  // full two-viewport registration and authentication journey above.
  for (const [width, height] of [[360, 640], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.goto(base + '/inicio');
    await route('/inicio');
    for (const [dark, contrast] of [[false, false], [true, false], [false, true], [true, true]]) {
      await setTheme(dark, contrast, true);
      await checkHeader('/inicio', true, true, false);
      await page.evaluate(async () => {
        await document.fonts.ready;
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      const state = await page.evaluate(() => {
        const hero = document.querySelector('.home-hero');
        const actions = Array.from(hero.querySelectorAll('.home-actions a'));
        const final = document.querySelector('.home-final a');
        const header = document.querySelector('app-navbar .navbar');
        const rect = node => node.getBoundingClientRect().toJSON();
        return {
          viewportWidth: innerWidth, viewportHeight: innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
          header: rect(header), title: rect(hero.querySelector('h1')),
          actions: actions.map(node => ({ href: node.getAttribute('href'), ...rect(node) })),
          final: { href: final.getAttribute('href'), ...rect(final) },
        };
      });
      const targets = [...state.actions, state.final];
      const mode = (dark ? 'dark' : 'light') + (contrast ? '-contrast' : '');
      if (state.scrollWidth > state.viewportWidth + 1 || state.actions.length !== 2 ||
          state.actions[0].href !== integratedRegisterHref || state.actions[1].href !== '/login?apresentacao=1' ||
          state.final.href !== integratedRegisterHref ||
          state.title.top < state.header.bottom - 2 ||
          targets.some(target => target.height < 44 || target.width < 44 ||
            target.left < -1 || target.right > state.viewportWidth + 1) ||
          (width === 360 && state.actions[0].bottom > height + 1)) {
        await page.screenshot({ path: out + '/' + width + '-' + mode + '-compact-failure.png', fullPage: true });
        throw new Error('Compact public entry geometry failed: ' + JSON.stringify({ width, height, mode, state }));
      }
      // The smallest viewport may scroll; every action must still be reachable.
      for (const selector of ['.home-actions a[href="/register?apresentacao=1"]', '.home-actions a[href="/login?apresentacao=1"]', '.home-final a[href="/register?apresentacao=1"]']) {
        const action = page.locator(selector);
        await action.scrollIntoViewIfNeeded();
        await action.click({ trial: true });
      }
      await footerSignature();
      await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
      await page.screenshot({ path: out + '/' + width + '-' + mode + '-compact-home.png', fullPage: true });
    }
  }
  return { status: 'PUBLIC_JOURNEY_PASS', viewports: 2, themes: 4, legalDocuments: 4, canonicalFooter: true, canonicalHeader: true, canonicalLoginModal: true, keyboardFocus: true, canonicalAuthLinks: true, canonicalPublicEntry: true, compactEntryViewports: 2 };
}
PLAYWRIGHT
)
CHECK_JOURNEY=${CHECK_JOURNEY//__REGISTRATION_CONFIGURATION__/$REGISTRATION_CONFIGURATION}
bash "$REGISTRATION_CLI" --expect-result '{"status":"PUBLIC_JOURNEY_PASS","viewports":2,"themes":4,"legalDocuments":4,"canonicalFooter":true,"canonicalHeader":true,"canonicalLoginModal":true,"keyboardFocus":true,"canonicalAuthLinks":true,"canonicalPublicEntry":true,"compactEntryViewports":2}' run-code "$CHECK_JOURNEY" | tee "$OUT/journey.log"
bash "$REGISTRATION_CLI" close
;;
*) echo "Unknown registration visual phase: ${1:-}" >&2; exit 2 ;;
esac
