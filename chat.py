from flask import Flask, request, jsonify, Response
from flask_cors import CORS
import requests
import os
import json
import re

from collections import deque

# config
OLLAMA_API_URL = "http://localhost:11434/api/generate"
MODEL_NAME = "llama3" # mistral
FRONTEND_ORIGIN = "http://localhost:3000"
PROMPT = "prompt3.txt"

# app init
app = Flask(__name__)
CORS(app, origins = [FRONTEND_ORIGIN])

# read prompt
with open(PROMPT, 'r', encoding = 'utf-8') as file:
    SYSTEM_PROMPT = file.read()

chat_history = deque(maxlen=50) # list[{"user": str, "bot": str}]


def build_full_prompt(user_input, n = 5):
    ''' compose the last 5 exchanges unless modified'''
    prompt_lines = [f"System: {SYSTEM_PROMPT}"]
    
    for pair in list(chat_history)[-n:]:  # only keep last n exchanges
        prompt_lines.append(f"User: {pair['user']}")
        prompt_lines.append(f"Bot: {pair['bot']}")
    prompt_lines.append(f"User: {user_input}")
    prompt_lines.append("Bot:")

    return "\n".join(prompt_lines)


def remove_emojis(text):
    emoji_pattern = re.compile(
        "["
        "\U0001F600-\U0001F64F"  # emoticons
        "\U0001F300-\U0001F5FF"  # symbols & pictographs
        "\U0001F680-\U0001F6FF"  # transport & map symbols
        "\U0001F1E0-\U0001F1FF"  # flags
        "\U00002700-\U000027BF"  # dingbats
        "\U000024C2-\U0001F251"  # enclosed characters
        "]+", flags=re.UNICODE
    )
    return emoji_pattern.sub('', text)


def chat_with_ollama(prompt):
    # non streaming call to ollama
    payload = {
        "model": MODEL_NAME,
        "prompt": prompt,
        "stream": False
    }
    try:
        response = requests.post(OLLAMA_API_URL, json=payload, timeout = 120)
        response.raise_for_status()
        return response.json().get("response", '')
    except requests.RequestException as e:
        return f"Error contacting model: {str(e)}"

# non streaming code  
@app.route("/api/chat", methods=["POST"])
def chat():
    data = request.get_json()
    user_input = data.get("message", '').strip()
    if not user_input:
        return jsonify({"error": "Message is required"}), 400 # this shouldnt happen hopefully
    
    full_prompt = build_full_prompt(user_input)
    bot_reply = chat_with_ollama(full_prompt)
    bot_reply = remove_emojis(bot_reply)

    # Store in memory
    chat_history.append({"user": user_input, "bot": bot_reply})
    return jsonify({"response": bot_reply})

# streaming output
@app.route("/api/stream", methods=["GET"])
def stream():
    user_input = (request.args.get("message") or '').strip()
    if not user_input:
        return jsonify({"error": "Message is required"}), 400 # this shouldnt happen hopefully
    full_prompt = build_full_prompt(user_input)


    def sse_generator():
        yield ": connected\n\n"
        try:
            response = requests.post(
                OLLAMA_API_URL,
                json = {"model": MODEL_NAME, "prompt": full_prompt, "stream": True},
                stream = True,
                timeout = 300,
            )
            response.raise_for_status()

            chunks = []
            for raw in response.iter_lines(decode_unicode=True):
                if not raw:
                    continue
                # ollama streams json per line
                try:
                    obj = json.loads(raw)
                except json.JSONDecodeError:
                    continue
                
                if "response" in obj:
                    piece = obj["response"]
                    chunks.append(piece)
                    yield f"data: {piece}\n\n" # send chunk

                if obj.get("done"):
                    # event is finished
                    bot_reply = remove_emojis(''.join(chunks))

                    # Store in memory
                    chat_history.append({"user": user_input, "bot": bot_reply})
                    yield "event: done\ndata:{}\n\n"
                    break
        except requests.RequestException as e:
            # end stream, send error event
            yield f"event: error\ndata: {str(e)}\n\n"

    headers = {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no",  # for nginx, prevents buffering
        "Access-Control-Allow-Origin": FRONTEND_ORIGIN,
    }

    return Response(sse_generator(), headers=headers)

if __name__ == "__main__":
    app.run(port=5000, threaded=True)