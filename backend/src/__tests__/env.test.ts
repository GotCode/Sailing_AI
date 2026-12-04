import { findConfigProblems, EXAMPLE_JWT_SECRET } from '../config/env';

describe('startup configuration check', () => {
  it('accepts a configuration with JWT_SECRET set', () => {
    expect(findConfigProblems({ JWT_SECRET: 'a-real-secret' })).toEqual([]);
  });

  it('reports a missing JWT_SECRET', () => {
    const problems = findConfigProblems({});
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('JWT_SECRET is not set');
  });

  it('reports a blank JWT_SECRET', () => {
    expect(findConfigProblems({ JWT_SECRET: '   ' })[0]).toContain('JWT_SECRET is not set');
  });

  it('rejects the .env.example secret in production only', () => {
    expect(findConfigProblems({ NODE_ENV: 'production', JWT_SECRET: EXAMPLE_JWT_SECRET })[0])
      .toContain('example value');
    expect(findConfigProblems({ NODE_ENV: 'development', JWT_SECRET: EXAMPLE_JWT_SECRET }))
      .toEqual([]);
  });
});
