import { describe, expect, it } from 'vitest';
import { hostScopedKeyName, isFlagsmithCloud, resolveEndpoints, sdkBaseUrl } from '../src/flagsmith/cli.js';

/**
 * Which hosts Flagr talks to. Flagsmith Cloud splits flags, events and the dashboard across
 * hosts; a self-hosted instance serves all three from one. Getting this wrong is silent: the SDK
 * drops events the wrong host refuses, so these are pinned here.
 */
describe('endpoint resolution', () => {
  it('uses the API host for everything on a self-hosted instance', () => {
    const e = resolveEndpoints({ apiUrl: 'http://localhost:8000/' }, {});
    expect(e).toEqual({
      apiUrl: 'http://localhost:8000',
      isCloud: false,
      sdkApiUrl: 'http://localhost:8000/api/v1/',
      cliSdkApiUrl: 'http://localhost:8000',
      eventsApiUrl: 'http://localhost:8000/api/',
      dashboardUrl: 'http://localhost:8000',
    });
  });

  it('uses the Edge API, the events API and app.flagsmith.com on Flagsmith Cloud', () => {
    const e = resolveEndpoints({ apiUrl: 'https://api.flagsmith.com' }, {});
    expect(e.isCloud).toBe(true);
    expect(e.sdkApiUrl).toBe('https://edge.api.flagsmith.com/api/v1/');
    expect(e.cliSdkApiUrl).toBe('https://edge.api.flagsmith.com');
    // The SDK appends v1/events to this.
    expect(e.eventsApiUrl).toBe('https://events.api.flagsmith.com/');
    expect(e.dashboardUrl).toBe('https://app.flagsmith.com');
  });

  it('lets exported variables win, in either spelling of the SDK URL', () => {
    for (const value of ['https://flags.example', 'https://flags.example/', 'https://flags.example/api/v1/']) {
      const e = resolveEndpoints(
        { apiUrl: 'https://api.flagsmith.com' },
        {
          FLAGSMITH_SDK_API_URL: value,
          FLAGSMITH_EVENTS_API_URL: 'https://events.example/',
          FLAGSMITH_DASHBOARD_URL: 'https://dash.example/',
        }
      );
      expect(e.sdkApiUrl, value).toBe('https://flags.example/api/v1/');
      expect(e.cliSdkApiUrl, value).toBe('https://flags.example');
      expect(e.eventsApiUrl).toBe('https://events.example/');
      expect(e.dashboardUrl).toBe('https://dash.example');
    }
  });

  it('honours sdkApiUrl from flagsmith.json when nothing is exported', () => {
    const e = resolveEndpoints({ apiUrl: 'https://flagsmith.internal', sdkApiUrl: 'https://sdk.internal' }, {});
    expect(e.sdkApiUrl).toBe('https://sdk.internal/api/v1/');
    expect(e.eventsApiUrl).toBe('https://flagsmith.internal/api/');
  });

  it('shows no dashboard links when the dashboard is private', () => {
    const e = resolveEndpoints({ apiUrl: 'http://flagsmith:8000' }, { FLAGSMITH_DASHBOARD_URL: 'none' });
    expect(e.dashboardUrl).toBe('');
    expect(e.sdkApiUrl).toBe('http://flagsmith:8000/api/v1/');
  });

  it('recognises Cloud by host only', () => {
    expect(isFlagsmithCloud('https://api.flagsmith.com')).toBe(true);
    expect(isFlagsmithCloud('https://api.flagsmith.com.example.org')).toBe(false);
    expect(isFlagsmithCloud('http://localhost:8000')).toBe(false);
    expect(isFlagsmithCloud('not a url')).toBe(false);
  });

  it('normalises an SDK URL to its host form', () => {
    expect(sdkBaseUrl('https://edge.api.flagsmith.com/api/v1/')).toBe('https://edge.api.flagsmith.com');
    expect(sdkBaseUrl('http://localhost:8000//')).toBe('http://localhost:8000');
  });

  it('names the host-scoped key variable the way the CLI does', () => {
    expect(hostScopedKeyName('http://localhost:8000')).toBe('FLAGSMITH_API_KEY_localhost_8000');
    expect(hostScopedKeyName('https://Flags.My-Co.example')).toBe('FLAGSMITH_API_KEY_flags_my__co_example');
  });
});
