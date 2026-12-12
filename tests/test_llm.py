import httpx

from app import config, llm


def test_groq_request_and_rate_limit_retry(monkeypatch):
    content = '{"category": "payment", "summary": "s", "suggested_reply": "r"}'
    request = httpx.Request("POST", config.GROQ_URL)
    responses = [
        httpx.Response(429, headers={"retry-after": "0"}, request=request),
        httpx.Response(200, json={"choices": [{"message": {"content": content}}]}, request=request),
    ]
    sent = []

    def fake_post(url, **kwargs):
        sent.append(kwargs)
        return responses.pop(0)

    monkeypatch.setattr(config, "GROQ_API_KEY", "test-key")
    monkeypatch.setattr(httpx, "post", fake_post)

    assert llm.analyze("الفلوس اتخصمت").category == "payment"
    assert len(sent) == 2
    schema = sent[0]["json"]["response_format"]["json_schema"]["schema"]
    assert schema["additionalProperties"] is False
