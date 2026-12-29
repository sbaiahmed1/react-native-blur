// Drives Firefox over Marionette to screenshot the lab page with its
// backdrop-filter drawn. Playwright's Firefox screenshot paints the page a
// second time without WebRender, which leaves every backdrop-filter out. The
// screenshot here is read back from the compositor instead, by drawWindow on
// the browser's own window from its chrome context.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { firefox } from 'playwright';

/** A Marionette connection: length-prefixed JSON packets, [0, id, command, params] out and [1, id, error, result] back. */
class Marionette {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.waiting = new Map();
    this.nextId = 1;
    this.hello = new Promise((resolve) => (this.onHello = resolve));
    socket.on('data', (chunk) => this.read(chunk));
  }

  read(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      const colon = this.buffer.indexOf(':');
      if (colon < 0) return;
      const length = Number(this.buffer.subarray(0, colon).toString());
      if (this.buffer.length < colon + 1 + length) return;
      const packet = JSON.parse(
        this.buffer.subarray(colon + 1, colon + 1 + length).toString()
      );
      this.buffer = this.buffer.subarray(colon + 1 + length);
      if (!Array.isArray(packet)) {
        this.onHello(packet);
        continue;
      }
      const [, id, error, result] = packet;
      const waiter = this.waiting.get(id);
      this.waiting.delete(id);
      if (error) waiter?.reject(new Error(`${error.error}: ${error.message}`));
      else waiter?.resolve(result);
    }
  }

  send(command, params = {}) {
    const id = this.nextId++;
    const body = JSON.stringify([0, id, command, params]);
    this.socket.write(`${Buffer.byteLength(body)}:${body}`);
    return new Promise((resolve, reject) =>
      this.waiting.set(id, { resolve, reject })
    );
  }
}

function connect(port, deadline) {
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.connect(port, '127.0.0.1');
      socket.once('connect', () => resolve(socket));
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() > deadline)
          reject(new Error('Firefox did not open its Marionette port'));
        else setTimeout(attempt, 200);
      });
    };
    attempt();
  });
}

/**
 * Starts Firefox and returns `shoot(url, width, height, file, scale)`, which
 * loads the page in a viewport of that size and writes a PNG of it at `scale`
 * image px per CSS px, and `close()`. Headless Firefox composites with software
 * WebRender; `headed` opens a window and uses the GPU.
 */
export async function launchFirefox({
  headed = false,
  port = 2828 + Math.floor(Math.random() * 2000),
} = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ffhome-'));
  const profile = path.join(home, 'profile');
  fs.mkdirSync(path.join(home, 'Library'), { recursive: true });
  fs.mkdirSync(profile);
  fs.writeFileSync(
    path.join(profile, 'user.js'),
    [
      `user_pref("marionette.port", ${port});`,
      'user_pref("browser.shell.checkDefaultBrowser", false);',
      'user_pref("browser.startup.homepage_override.mstone", "ignore");',
      'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
      'user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);',
      'user_pref("browser.aboutwelcome.enabled", false);',
      'user_pref("ui.systemUsesDarkTheme", 0);',
      'user_pref("layout.css.prefers-color-scheme.content-override", 1);',
      '',
    ].join('\n')
  );
  const args = ['-marionette', '-no-remote', '-profile', profile];
  if (!headed) args.push('-headless');
  const child = spawn(firefox.executablePath(), args, {
    // Firefox cannot write to ~/Library/Application Support from the sandbox.
    // Marionette runs script in the browser's own context only with system access allowed.
    env: {
      ...process.env,
      HOME: home,
      CFFIXED_USER_HOME: home,
      MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1',
    },
    stdio: 'ignore',
  });
  const client = new Marionette(await connect(port, Date.now() + 30000));
  await client.hello;
  const session = await client.send('WebDriver:NewSession', {
    capabilities: {},
  });

  async function chrome(script, args = []) {
    await client.send('Marionette:SetContext', { value: 'chrome' });
    try {
      const { value } = await client.send('WebDriver:ExecuteAsyncScript', {
        script,
        args,
      });
      return value;
    } finally {
      await client.send('Marionette:SetContext', { value: 'content' });
    }
  }

  async function shoot(url, width, height, file, scale = 1) {
    await chrome(
      `Services.prefs.setCharPref('layout.css.devPixelsPerPx', String(arguments[0])); arguments[1]();`,
      [scale]
    );
    await client.send('WebDriver:Navigate', { url });
    // A Firefox window has a smallest width, so a narrow page gets a wider viewport.
    width = Math.max(width, Math.ceil(600 / scale));
    // Size the window so the page's viewport is the size asked for.
    for (let attempt = 0; attempt < 4; attempt++) {
      const { value: inner } = await client.send('WebDriver:ExecuteScript', {
        script:
          'return [window.innerWidth, window.innerHeight, window.outerWidth, window.outerHeight];',
        args: [],
      });
      if (inner[0] === width && inner[1] === height) break;
      await client.send('WebDriver:SetWindowRect', {
        width: inner[2] + width - inner[0],
        height: inner[3] + height - inner[1],
      });
    }
    await client.send('WebDriver:ExecuteAsyncScript', {
      script: `
        const done = arguments[arguments.length - 1];
        const wait = () => (window.__ready ? setTimeout(done, 300) : setTimeout(wait, 50));
        wait();`,
      args: [],
    });
    const dataUrl = await chrome(
      `
      const done = arguments[arguments.length - 1];
      try {
        const rect = gBrowser.selectedBrowser.getBoundingClientRect();
        const ratio = window.devicePixelRatio;
        const canvas = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
        canvas.width = Math.round(rect.width * ratio);
        canvas.height = Math.round(rect.height * ratio);
        const context = canvas.getContext('2d');
        context.scale(ratio, ratio);
        // USE_WIDGET_LAYERS reads the frame back from the compositor, which is
        // where WebRender draws a backdrop-filter. Gecko drops that flag
        // unless DRAW_VIEW and DRAW_CARET come with it.
        context.drawWindow(
          window, rect.left, rect.top, rect.width, rect.height, 'rgb(128, 128, 128)',
          context.DRAWWINDOW_USE_WIDGET_LAYERS | context.DRAWWINDOW_DRAW_VIEW |
            context.DRAWWINDOW_DRAW_CARET);
        done(canvas.toDataURL('image/png'));
      } catch (error) {
        done('error: ' + error);
      }`
    );
    if (!dataUrl.startsWith('data:image/png;base64,')) throw new Error(dataUrl);
    fs.writeFileSync(file, Buffer.from(dataUrl.slice(22), 'base64'));
  }

  return {
    version: `${session.capabilities.browserVersion}`,
    /** What composites the window, such as "WebRender" or "WebRender (Software)". */
    compositor: () =>
      chrome('arguments[0](window.windowUtils.layerManagerType);'),
    shoot,
    chrome,
    async close() {
      try {
        await client.send('Marionette:Quit', { flags: ['eForceQuit'] });
      } catch {
        // Firefox closes the socket as it quits.
      }
      child.kill();
    },
  };
}
