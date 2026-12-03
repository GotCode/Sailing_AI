import { AxiosError, AxiosInstance } from 'axios';
import { WindyForecastProvider, createForecastProviderFromEnv } from '../windyClient';

const KEY = 'secret-test-key-123';
const t0 = Date.now() + 3600000;
const t1 = t0 + 3 * 3600000;

function fakeHttp(handler: (body: Record<string, unknown>) => unknown) {
  const post = jest.fn(async (_url: string, body: Record<string, unknown>) => {
    const result = handler(body);
    if (result instanceof Error) throw result;
    return { data: result };
  });
  return { http: { post } as unknown as AxiosInstance, post };
}

const windData = {
  ts: [t0, t1],
  'wind_u-surface': [0, -10],
  'wind_v-surface': [-10, 0],
  'gust-surface': [12, 15],
};

describe('WindyForecastProvider', () => {
  it('merges wind and waves, converting m/s to knots', async () => {
    const { http, post } = fakeHttp((body) =>
      body.model === 'gfs'
        ? windData
        : { ts: [t0, t1], 'waves_height-surface': [1.5, 3.2], 'waves_period-surface': [7, 9] }
    );
    const forecasts = await new WindyForecastProvider(KEY, http).getForecast({ latitude: 30, longitude: -70 }, 24);

    expect(post).toHaveBeenCalledTimes(2);
    expect(forecasts).toHaveLength(2);
    expect(forecasts[0]).toMatchObject({ windSpeed: 19.4, windDirection: 0, gustSpeed: 23.3, waveHeight: 1.5, wavePeriod: 7 });
    expect(forecasts[1]).toMatchObject({ windDirection: 90, waveHeight: 3.2 });
  });

  it('keeps going with wind only when wave data is unavailable', async () => {
    const { http } = fakeHttp((body) => (body.model === 'gfs' ? windData : new Error('no waves inland')));
    const forecasts = await new WindyForecastProvider(KEY, http).getForecast({ latitude: 30, longitude: -70 }, 24);
    expect(forecasts.map((f) => f.waveHeight)).toEqual([null, null]);
  });

  it('accepts the alternative gust field name and falls back to mean wind when gusts are missing', async () => {
    const { http } = fakeHttp((body) =>
      body.model === 'gfs'
        ? { ts: [t0], 'wind_u-surface': [0], 'wind_v-surface': [-10], 'windGust-surface': [null] }
        : { ts: [] }
    );
    const [f] = await new WindyForecastProvider(KEY, http).getForecast({ latitude: 30, longitude: -70 }, 24);
    expect(f.gustSpeed).toBe(f.windSpeed);
  });

  it('only returns steps inside the requested horizon', async () => {
    const { http } = fakeHttp((body) => (body.model === 'gfs' ? windData : { ts: [] }));
    const forecasts = await new WindyForecastProvider(KEY, http).getForecast({ latitude: 30, longitude: -70 }, 2);
    expect(forecasts).toHaveLength(1);
  });

  it('caches nearby points for a short while', async () => {
    const { http, post } = fakeHttp((body) => (body.model === 'gfs' ? windData : { ts: [] }));
    const provider = new WindyForecastProvider(KEY, http);
    await provider.getForecast({ latitude: 30.01, longitude: -70.01 }, 24);
    await provider.getForecast({ latitude: 30.02, longitude: -70.02 }, 24);
    expect(post).toHaveBeenCalledTimes(2); // one wind + one wave request in total
  });

  it('reports HTTP errors without leaking the API key', async () => {
    const error = new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 401,
      data: {},
      statusText: 'Unauthorized',
      headers: {},
      config: { headers: {} } as never,
    });
    const { http } = fakeHttp(() => error);
    await expect(new WindyForecastProvider(KEY, http).getForecast({ latitude: 1, longitude: 1 }, 24)).rejects.toThrow(
      'Windy rejected the server API key'
    );
    await expect(new WindyForecastProvider(KEY, http).getForecast({ latitude: 2, longitude: 2 }, 24)).rejects.not.toThrow(KEY);
  });
});

describe('createForecastProviderFromEnv', () => {
  const original = process.env.WINDY_API_KEY;
  afterEach(() => {
    process.env.WINDY_API_KEY = original;
  });

  it('is null without a real key', () => {
    delete process.env.WINDY_API_KEY;
    expect(createForecastProviderFromEnv()).toBeNull();
    process.env.WINDY_API_KEY = 'your-windy-api-key';
    expect(createForecastProviderFromEnv()).toBeNull();
    process.env.WINDY_API_KEY = KEY;
    expect(createForecastProviderFromEnv()).toBeInstanceOf(WindyForecastProvider);
  });
});
