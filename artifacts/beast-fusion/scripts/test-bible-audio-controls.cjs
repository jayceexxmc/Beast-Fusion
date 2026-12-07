const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { browserTab, sleep } = require('./browser-test-tools.cjs');

async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bible-audio-controls-'));
  const port = 9251;
  const chrome = spawn('/repl/tools/bin/chromium', [
    '--headless', '--no-sandbox', '--disable-dev-shm-usage',
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });
  let browser;

  try {
    let ready = false;
    for (let i = 0; i < 60; i += 1) {
      try { ready = (await fetch(`http://127.0.0.1:${port}/json/version`)).ok; } catch {}
      if (ready) break;
      await sleep(250);
    }
    assert(ready, 'Chromium unavailable');
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    browser = await browserTab(target.id, port);
    await browser.navigate('/');
    await browser.wait("!!document.querySelector('#root')");
    await browser.evaluate(`(async () => {
      const [reactModule, domModule, playerModule] = await Promise.all([
        import('/node_modules/.vite/deps/react.js'),
        import('/node_modules/.vite/deps/react-dom_client.js'),
        import('/src/components/bible-audio-player.tsx'),
      ]);
      const React = reactModule.default || reactModule;
      const ReactDOM = domModule.default || domModule;
      window.__audioSpoken = [];
      window.__audioVerse = null;
      window.__audioSpeech = {
        cancel() {},
        pause() {},
        resume() {},
        speak(utterance) {
          window.__audioSpoken.push(utterance);
          queueMicrotask(() => utterance.onstart?.());
        },
      };
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: window.__audioSpeech });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        configurable: true,
        value: class SpeechSynthesisUtterance {
          constructor(text) { this.text = text; }
        },
      });
      document.querySelector('#root').style.display = 'none';
      const host = document.createElement('main');
      host.style.cssText = 'max-width:390px;padding:12px';
      document.body.appendChild(host);
      const verses = [
        { verse: 1, text: 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen' },
        { verse: 2, text: 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi' },
        { verse: 3, text: 'red orange yellow green blue indigo violet copper silver gold white black gray brown pink' },
      ];
      const Fixture = () => {
        const [startVerse, setStartVerse] = React.useState(null);
        return React.createElement('div', null,
          React.createElement(playerModule.BibleAudioPlayer, {
            chapterKey: 'no-chapter',
            chapterTitle: '',
            verses,
            translation: 'World English Bible',
            progressOwnerId: '',
            ready: true,
            onNextChapter: () => false,
            onActivity: () => {},
            onPlaybackChange: () => {},
            onVerseChange: verse => { window.__audioVerse = verse; },
            onRegisterVerseStarter: starter => setStartVerse(() => starter),
          }),
          React.createElement('button', {
            type: 'button',
            disabled: !startVerse,
            'data-testid': 'mock-headphone-verse-2',
            onClick: () => startVerse?.(2),
          }, 'Listen to verse 2'),
        );
      };
      ReactDOM.createRoot(host).render(React.createElement(Fixture));
    })()`);
    await browser.wait("!!document.querySelector('[data-testid=range-bible-audio-position]')");
    await browser.wait("!!document.querySelector('[data-testid=mock-headphone-verse-2]')&&!document.querySelector('[data-testid=mock-headphone-verse-2]').disabled");

    const setSeek = value => browser.evaluate(`(() => {
      const input = document.querySelector('[data-testid="range-bible-audio-position"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${Number(value)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    })()`);
    await setSeek(2.5);
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=range-bible-audio-position]').value"), '2.5',
      'an idle seek should remain at the chosen timestamp');
    await browser.click('[data-testid=button-bible-audio-toggle]');
    await browser.wait('window.__audioSpoken.length === 1');
    assert.match(await browser.evaluate('window.__audioSpoken[0].text'), /^six /,
      'starting after an idle seek should skip earlier words');

    await browser.click('[data-testid=button-bible-audio-toggle]');
    await browser.wait("document.querySelector('[data-testid=button-bible-audio-toggle]').textContent.includes('Resume')");
    const spokenBeforePausedSeek = await browser.evaluate('window.__audioSpoken.length');
    await setSeek(8.25);
    assert.equal(await browser.evaluate('window.__audioSpoken.length'), spokenBeforePausedSeek,
      'a paused seek should not resume speech before the player is resumed');
    assert.match(await browser.evaluate("document.querySelector('[data-testid=range-bible-audio-position]').getAttribute('aria-valuetext')"), /verse 2/i,
      'a paused seek should update the displayed verse');
    await browser.click('[data-testid=button-bible-audio-toggle]');
    await browser.wait('window.__audioSpoken.length === 2');
    assert.match(await browser.evaluate('window.__audioSpoken[1].text'), /^delta /,
      'resuming should speak from the selected word in verse two');

    await setSeek(15.4);
    await browser.wait('window.__audioSpoken.length === 3');
    assert.match(await browser.evaluate('window.__audioSpoken[2].text'), /^green /,
      'a playing seek should immediately restart at the selected position');
    await browser.click('[data-testid=mock-headphone-verse-2]');
    await browser.wait('window.__audioSpoken.length === 4');
    assert.equal(await browser.evaluate('window.__audioVerse'), 2,
      'starting from a verse should select that verse');
    assert.match(await browser.evaluate('window.__audioSpoken[3].text'), /^alpha /,
      'starting from a verse should begin at the verse’s first word');

    const phoneControls = await browser.evaluate(`(() => {
      const slider = document.querySelector('[data-testid="range-bible-audio-position"]');
      return { width: slider.getBoundingClientRect().width, height: slider.getBoundingClientRect().height };
    })()`);
    assert(phoneControls.width >= 300, 'the seek control should remain wide and usable on a phone viewport');
    assert(phoneControls.height >= 20, 'the seek control should retain a touch-sized target');
    console.log('PASS: idle, paused, playing, verse-start, and phone-width audio controls behave as expected.');
  } catch (error) {
    if (browser) console.error('Fixture:', await browser.evaluate('document.body.innerText.slice(-1000)'));
    throw error;
  } finally {
    if (browser) try { await browser.close(); } catch {}
    chrome.kill('SIGTERM');
    await new Promise(resolve => {
      chrome.once('exit', resolve);
      setTimeout(resolve, 1500);
    });
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}

main().catch(error => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
