import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { endWithTheWindow, receiveFiles } from './app-lifecycle';

function fakeApp() {
  const app = new EventEmitter() as EventEmitter & { quit: ReturnType<typeof vi.fn> };
  app.quit = vi.fn();
  return app;
}

function received() {
  const app = fakeApp();
  const offer = vi.fn();
  const focus = vi.fn();
  receiveFiles(app as never, { offer, focus });
  return { app, offer, focus };
}

const event = () => ({ preventDefault: vi.fn() });

describe('files from Finder (open-file)', () => {
  it('opens each one, tells macOS it is taken, and comes forward', () => {
    const { app, offer, focus } = received();
    const first = event();
    app.emit('open-file', first, '/Users/dana/Matters/Ashford/Depo of Lee.pdf');
    app.emit('open-file', event(), '/Users/dana/Matters/Ashford/Exhibit 2.docx');
    expect(first.preventDefault).toHaveBeenCalled();
    expect(offer.mock.calls.map(([launch]) => launch)).toEqual([
      { intent: 'open', paths: ['/Users/dana/Matters/Ashford/Depo of Lee.pdf'] },
      { intent: 'open', paths: ['/Users/dana/Matters/Ashford/Exhibit 2.docx'] },
    ]);
    expect(focus).toHaveBeenCalledTimes(2);
  });

  it('takes a name that is only a device on Windows', () => {
    const { app, offer } = received();
    app.emit('open-file', event(), '/Users/dana/aux.pdf');
    expect(offer).toHaveBeenCalledWith({ intent: 'open', paths: ['/Users/dana/aux.pdf'] });
  });

  it.each(['/Applications/Tool.app', 'relative.pdf', '/Users/dana/run.command'])(
    'does not open %s',
    (path) => {
      const { app, offer } = received();
      app.emit('open-file', event(), path);
      expect(offer).not.toHaveBeenCalled();
    }
  );
});

describe('files from a second launch (Windows and Linux)', () => {
  it('reads the command line it was handed', () => {
    const { app, offer, focus } = received();
    app.emit('second-instance', {}, ['legion-pdf', '--combine', '/m/a.pdf'], '/m');
    expect(offer).toHaveBeenCalledWith({ intent: 'combine', paths: ['/m/a.pdf'] });
    expect(focus).toHaveBeenCalled();
  });
});

describe('when the app ends', () => {
  it('ends with its window on every system, so no second window can skip the unsaved question', () => {
    const app = fakeApp();
    endWithTheWindow(app as never, vi.fn());
    app.emit('window-all-closed');
    expect(app.quit).toHaveBeenCalledTimes(1);
  });

  it('comes forward when its Dock icon is clicked', () => {
    const app = fakeApp();
    const focus = vi.fn();
    endWithTheWindow(app as never, focus);
    app.emit('activate');
    expect(focus).toHaveBeenCalledTimes(1);
  });
});
