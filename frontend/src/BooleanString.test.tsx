import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

const DESCRIPTION = 'Seeking an engineering leader with experience building teams at early-stage startups.';
const BOOLEAN_STRING = '("CTO" OR "Chief Technology Officer" OR "Head of Engineering" OR "Co-Founder & CTO")';

function jsonResponse(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: vi.fn().mockResolvedValue(data)
  } as unknown as Response;
}

function successfulBooleanResponse() {
  return jsonResponse({ success: true, boolean_string: BOOLEAN_STRING });
}

function selectBoolean() {
  fireEvent.click(screen.getByRole('button', { name: 'Boolean String' }));
  return screen.getByLabelText('PASTE RAW JOB DESCRIPTION');
}

function enterBooleanDescription(value = DESCRIPTION) {
  const input = selectBoolean();
  fireEvent.change(input, { target: { value } });
  return input;
}

function submitBoolean() {
  fireEvent.click(screen.getByRole('button', { name: 'Generate Boolean String' }));
}

describe('Boolean String feature integration', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('job_weaver_cache_scope_v2', 'local');
    vi.stubGlobal('fetch', vi.fn());
  });

  it('adds a fifth target card and gives Boolean mode only the job-description input', async () => {
    render(<App />);
    const targets = within(screen.getByRole('group', { name: 'SELECT TARGET CLIENT' }));
    expect(targets.getAllByRole('button').map(button => button.textContent)).toEqual([
      'Mercor', 'Micro1', 'Turing', 'Domain Page', 'Boolean String'
    ]);
    expect(targets.getByRole('button', { name: 'Mercor' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(targets.getByRole('button', { name: 'Domain Page' }));
    expect(screen.getByRole('group', { name: 'OPTIONS' })).toBeInTheDocument();
    const input = selectBoolean();

    expect(targets.getByRole('button', { name: 'Boolean String' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByLabelText('JOB LINK (OPTIONAL)')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('group', { name: 'OPTIONS' })).not.toBeInTheDocument();
      expect(screen.queryByRole('group', { name: 'SELECT DOMAIN PAGE' })).not.toBeInTheDocument();
    });
    expect(screen.getAllByRole('textbox')).toEqual([input]);
    expect(screen.queryByRole('button', { name: 'Generate' })).not.toBeInTheDocument();

    submitBoolean();
    expect(screen.getByRole('alert')).toHaveTextContent('Please paste the job description.');
    fireEvent.change(input, { target: { value: '   \n  ' } });
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(screen.getByRole('alert')).toHaveTextContent('Please paste the job description.');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('posts only the new JD despite an invalid existing job URL, and copies the result as plain text', async () => {
    const token = 'runtime-boolean-token';
    sessionStorage.setItem('job_weaver_api_token', token);
    const writeText = vi.fn().mockResolvedValue(undefined);
    const write = vi.fn();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText, write }
    });
    vi.mocked(fetch).mockResolvedValue(successfulBooleanResponse());
    render(<App />);
    fireEvent.change(screen.getByLabelText('JOB LINK (OPTIONAL)'), { target: { value: 'invalid-url' } });
    fireEvent.change(screen.getByLabelText('PASTE RAW JOB DESCRIPTION'), { target: { value: 'Existing client JD' } });
    const cacheBefore = JSON.stringify(localStorage);

    enterBooleanDescription(`  ${DESCRIPTION}\n `);
    submitBoolean();

    const output = await screen.findByRole('textbox', { name: 'BOOLEAN STRING' });
    expect(output).toHaveValue(BOOLEAN_STRING);
    expect(output).toHaveAttribute('readonly');
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('http://127.0.0.1:8000/generate-boolean');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ raw_jd: DESCRIPTION });
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${token}`);
    expect(init?.signal?.aborted).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Copy String' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Copied!');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(BOOLEAN_STRING);
    expect(write).not.toHaveBeenCalled();
    expect(JSON.stringify(localStorage)).toBe(cacheBefore);
    expect(screen.queryByRole('textbox', { name: 'Editable job description' })).not.toBeInTheDocument();
  });

  it('renders response text literally and clears stale output when the JD is edited', async () => {
    const literalString = '("CTO" OR "<img src=x onerror=alert(1)>")';
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ success: true, boolean_string: literalString }));
    const { container } = render(<App />);
    const input = enterBooleanDescription();
    fireEvent.keyDown(input, { key: 'Enter', metaKey: true });

    expect(await screen.findByRole('textbox', { name: 'BOOLEAN STRING' })).toHaveValue(literalString);
    expect(container.querySelector('img')).toBeNull();
    fireEvent.change(input, { target: { value: 'A different job description' } });
    expect(screen.queryByRole('textbox', { name: 'BOOLEAN STRING' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy String' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(input).toHaveValue('');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      name: 'server failure',
      response: () => Promise.resolve(jsonResponse({ detail: 'Generation rate limit exceeded' }, 429)),
      message: 'Generation rate limit exceeded'
    },
    {
      name: 'application failure',
      response: () => Promise.resolve(jsonResponse({ success: false, error: 'Generation failed' })),
      message: 'Generation failed'
    },
    {
      name: 'validation failure',
      response: () => Promise.resolve(jsonResponse({ detail: [{ loc: ['body', 'raw_jd'], msg: 'Invalid description' }] }, 422)),
      message: 'raw_jd: Invalid description'
    },
    {
      name: 'unreadable response',
      response: () => Promise.resolve({ ok: false, status: 502, json: vi.fn().mockRejectedValue(new SyntaxError('Unexpected token')) } as unknown as Response),
      message: 'The server returned an unreadable response. Please try again.'
    },
    {
      name: 'missing result',
      response: () => Promise.resolve(jsonResponse({ success: true })),
      message: 'The server returned an empty Boolean string. Please try again.'
    },
    {
      name: 'invalid result type',
      response: () => Promise.resolve(jsonResponse({ success: true, boolean_string: ['CTO'] })),
      message: 'The server returned an empty Boolean string. Please try again.'
    },
    {
      name: 'blank result',
      response: () => Promise.resolve(jsonResponse({ success: true, boolean_string: ' \n ' })),
      message: 'The server returned an empty Boolean string. Please try again.'
    },
    {
      name: 'network failure',
      response: () => Promise.reject(new TypeError('Failed to fetch')),
      message: 'Failed to fetch'
    }
  ])('shows a readable $name and lets the same JD retry successfully', async ({ response, message }) => {
    vi.mocked(fetch).mockImplementationOnce(response).mockResolvedValueOnce(successfulBooleanResponse());
    render(<App />);
    const input = enterBooleanDescription();
    submitBoolean();

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(input).toHaveValue(DESCRIPTION);
    expect(input).not.toBeDisabled();
    expect(screen.queryByRole('textbox', { name: 'BOOLEAN STRING' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Generate Boolean String' })).not.toBeDisabled();
    submitBoolean();

    expect(await screen.findByRole('textbox', { name: 'BOOLEAN STRING' })).toHaveValue(BOOLEAN_STRING);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [url, init] of vi.mocked(fetch).mock.calls) {
      expect(url).toBe('http://127.0.0.1:8000/generate-boolean');
      expect(JSON.parse(String(init?.body))).toEqual({ raw_jd: DESCRIPTION });
    }
  });

  it('allows one pending generation and aborts it when the user switches to an existing client', async () => {
    let finishRequest!: (response: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>(resolve => { finishRequest = resolve; }));
    render(<App />);
    const input = enterBooleanDescription();
    const form = input.closest('form')!;
    submitBoolean();

    expect(screen.getByRole('button', { name: 'Generating...' })).toBeDisabled();
    expect(input).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Generating your Boolean string...');
    fireEvent.submit(form);
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(fetch).toHaveBeenCalledTimes(1);
    const signal = vi.mocked(fetch).mock.calls[0][1]?.signal;
    expect(signal?.aborted).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Turing' }));
    expect(signal?.aborted).toBe(true);
    expect(screen.getByLabelText('JOB LINK (OPTIONAL)')).toBeInTheDocument();
    await act(async () => { finishRequest(successfulBooleanResponse()); });
    expect(screen.queryByRole('textbox', { name: 'BOOLEAN STRING' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    vi.mocked(fetch).mockResolvedValueOnce(successfulBooleanResponse());
    enterBooleanDescription('A new JD after cancellation');
    submitBoolean();
    expect(await screen.findByRole('textbox', { name: 'BOOLEAN STRING' })).toHaveValue(BOOLEAN_STRING);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('preserves the existing client JD, URL, domain, and output choices and still uses parse-jd', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(successfulBooleanResponse())
      .mockResolvedValueOnce(jsonResponse({
        success: true,
        id: 'preserved-domain-output',
        jd: '<p>Existing workflow JD</p>',
        email: '<p>Existing workflow InMail</p>',
        is_domain_page: true,
        version: 'v4'
      }));
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Domain Page' }));
    fireEvent.click(screen.getByRole('button', { name: 'STEMSyncAI' }));
    fireEvent.click(screen.getByRole('button', { name: 'InMail Draft' }));
    fireEvent.change(screen.getByLabelText('JOB LINK (OPTIONAL)'), {
      target: { value: 'https://example.com/original-job' }
    });
    fireEvent.change(screen.getByLabelText('PASTE RAW JOB DESCRIPTION'), {
      target: { value: 'The original client job description' }
    });

    enterBooleanDescription();
    submitBoolean();
    await screen.findByRole('textbox', { name: 'BOOLEAN STRING' });
    fireEvent.click(screen.getByRole('button', { name: 'Domain Page' }));
    expect(screen.getByLabelText('PASTE RAW JOB DESCRIPTION')).toHaveValue('The original client job description');
    expect(screen.getByLabelText('JOB LINK (OPTIONAL)')).toHaveValue('https://example.com/original-job');
    expect(screen.getByRole('button', { name: 'STEMSyncAI' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'InMail Draft' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Job Description' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));

    expect(await screen.findByText('Existing workflow JD')).toBeInTheDocument();
    expect(screen.queryByText('Existing workflow InMail')).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
    const [url, init] = vi.mocked(fetch).mock.calls[1];
    expect(url).toBe('http://127.0.0.1:8000/parse-jd');
    expect(JSON.parse(String(init?.body))).toEqual({
      raw_jd: 'The original client job description',
      url: 'https://example.com/original-job',
      client: 'stemsyncai',
      output_selection: { inmail: false, jd: true }
    });
  });
});
