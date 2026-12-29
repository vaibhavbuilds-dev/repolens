import { afterEach, describe, expect, it, vi } from "vitest";
import { AIProviderError, fetchAIProviderJson, generateFileExplanation, generateRepoAnswer, getAIProviderStatus, parseCitationsFromText } from "@/lib/ai/provider";
import type { RetrievedChunk } from "@/lib/retrieval";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("AI provider request reliability", () => {
  it("detects Gemini configuration without exposing its API key", () => {
    vi.stubEnv("AI_PROVIDER", "gemini");
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-secret");
    vi.stubEnv("GEMINI_MODEL", "");

    const status = getAIProviderStatus();
    expect(status).toMatchObject({
      configured: true,
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      envHint: "GEMINI_API_KEY configured",
    });
    expect(JSON.stringify(status)).not.toContain("test-gemini-secret");
  });

  it("retries a rate-limited response and returns the next valid response", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("rate limited", {
        status: 429,
        headers: { "retry-after": "0" },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchAIProviderJson(
      "https://provider.example.test/chat",
      { method: "POST" },
      "test-provider"
    );

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry non-transient authentication failures", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("secret provider detail should not leak", { status: 401 })
    );
    vi.stubGlobal("fetch", fetchMock);

    let caught: unknown;
    try {
      await fetchAIProviderJson(
        "https://provider.example.test/chat",
        { method: "POST" },
        "test-provider"
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AIProviderError);
    expect(caught).toMatchObject({ statusCode: 401, retryable: false });
    expect(String(caught)).not.toContain("secret provider detail");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a transient network failure", async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error("socket reset"))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchAIProviderJson(
      "https://provider.example.test/chat",
      { method: "POST" },
      "test-provider"
    );

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries a malformed success payload rather than returning invalid JSON data", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("not-json", { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchAIProviderJson(
      "https://provider.example.test/chat",
      { method: "POST" },
      "test-provider"
    );

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falls back to deterministic repository citations after provider retries are exhausted", async () => {
    vi.stubEnv("AI_PROVIDER", "openai");
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network unavailable")));

    const chunk: RetrievedChunk = {
      filePath: "src/auth.ts",
      startLine: 4,
      endLine: 5,
      symbolName: "authenticate",
      chunkType: "symbol",
      content: "export function authenticate() {\n  return true;\n}",
      score: 10,
    };

    const answer = await generateRepoAnswer({
      projectName: "Example",
      question: "Where is auth handled?",
      history: [],
      chunks: [chunk],
    });

    expect(answer.providerUsed).toBe("static-retrieval-fallback");
    expect(answer.content).toContain("AI provider temporarily unavailable");
    expect(answer.rawCitations).toEqual([{
      filePath: "src/auth.ts",
      startLine: 4,
      endLine: 5,
      symbolName: "authenticate",
    }]);
  });


  it("falls back to indexed structural metadata when file explanation provider calls fail", async () => {
    vi.stubEnv("AI_PROVIDER", "openai");
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network unavailable")));

    const result = await generateFileExplanation({
      projectName: "Example",
      filePath: "src/auth.ts",
      language: "TypeScript",
      category: "service",
      content: "export function authenticate() {\n  return true;\n}",
      startLine: 1,
      endLine: 2,
      symbols: [{
        name: "authenticate",
        kind: "function",
        startLine: 1,
        endLine: 2,
      }],
      imports: [],
      dependents: [],
    });

    expect(result.providerUsed).toBe("static-analysis-fallback");
    expect(result.explanation).toContain("AI provider temporarily unavailable");
    expect(result.sources).toEqual([{
      filePath: "src/auth.ts",
      startLine: 1,
      endLine: 2,
      verified: true,
    }]);
  });


  const askChunk: RetrievedChunk = {
    filePath: "lib/core/dispatchRequest.js",
    startLine: 10,
    endLine: 12,
    symbolName: "dispatchRequest",
    chunkType: "symbol",
    content: "function dispatchRequest(config) {\n  const adapter = adapters.getAdapter(config.adapter || defaults.adapter);\n  return adapter(config).then(onAdapterResolution, onAdapterRejection);\n}",
    score: 10,
  };

  function chatResponse(content: string) {
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }

  it("retries once with exact citation format when the first answer has no valid citation", async () => {
    vi.stubEnv("AI_PROVIDER", "openai");
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(chatResponse("Axios picks an adapter and dispatches the request through it."))
      .mockResolvedValueOnce(chatResponse(
        "Axios picks an adapter and dispatches through it `lib/core/dispatchRequest.js` (lines 10-12).\n\nSources:\n- `lib/core/dispatchRequest.js` (lines 10-12)"
      ));
    vi.stubGlobal("fetch", fetchMock);

    const answer = await generateRepoAnswer({
      projectName: "axios",
      question: "How does axios handle requests?",
      history: [],
      chunks: [askChunk],
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(answer.content).toContain("dispatches through it");
    expect(answer.rawCitations).toEqual([{
      filePath: "lib/core/dispatchRequest.js",
      startLine: 10,
      endLine: 12,
      symbolName: "dispatchRequest",
    }]);
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(firstBody.messages[0].content).toContain("`lib/core/dispatchRequest.js` (lines 10-12)");
    const retryBody = JSON.parse(String(fetchMock.mock.calls[1][1].body));
    expect(JSON.stringify(retryBody)).toContain("rejected because it contained no citation");
  });

  it("stays unverified when the correction retry still cites nothing valid", async () => {
    vi.stubEnv("AI_PROVIDER", "openai");
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(chatResponse("Axios handles requests somehow [Source 1]."))
      .mockResolvedValueOnce(chatResponse("Still no exact citation `dispatchRequest.js` (lines 1-2)."));
    vi.stubGlobal("fetch", fetchMock);

    const answer = await generateRepoAnswer({
      projectName: "axios",
      question: "How does axios handle requests?",
      history: [],
      chunks: [askChunk],
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(answer.content).toContain("couldn't verify");
    expect(answer.rawCitations).toEqual([]);
  });

  it("accepts exact-path colon range citations but rejects basename-only", () => {
    expect(parseCitationsFromText("See `lib/core/dispatchRequest.js`:11-12 for the adapter call.", [askChunk]))
      .toEqual([{ filePath: "lib/core/dispatchRequest.js", startLine: 11, endLine: 12, symbolName: "dispatchRequest" }]);
    expect(parseCitationsFromText("See `dispatchRequest.js` (lines 10-12).", [askChunk])).toEqual([]);
    expect(parseCitationsFromText("See `lib/core/dispatchRequest.js` (lines 1-99).", [askChunk])).toEqual([]);
  });

});
