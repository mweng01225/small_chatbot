import React, { useRef, useState } from "react";

const API_BASE = "http://localhost:5000";

export default function ChatBox() {
const [messages, setMessages] = useState([]);
const [input, setInput] = useState("");
const [loading, setLoading] = useState(false);
const esRef = useRef(null); // hold the current eventsource
const listRef = useRef(null); // for autoscroll

function autoScroll() {
    // scroll to bottom after each append
    requestAnimationFrame(() => {
    if (listRef.current) {
        listRef.current.scrollTop = listRef.current.scrollHeight;
    }
    });
}

async function sendNonStreaming(message) {
    const res = await fetch(`${API_BASE}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
    });
    const data = await res.json();
    return data.response ?? "…";
}

function sendStreaming(message) {
    return new Promise((resolve, reject) => {
        try {
            // close any previous stream
            if (esRef.current) {
                esRef.current.close();
            }

            const url = `${API_BASE}/api/stream?message=${encodeURIComponent(message)}`;
            const es = new EventSource(url, { withCredentials: false });
            esRef.current = es;

            // add a placeholder bot message that will be appended to
            let botIndex = -1;
            setMessages((prev) => {
                const next = [...prev, { sender: "bot", text: "" }];
                botIndex = next.length - 1;
                return next;
            });

            es.onmessage = (e) => {
                const chunk = e.data || "";
                setMessages((prev) => {
                    const next = [...prev];
                    next[botIndex] = { ...next[botIndex], text: next[botIndex].text + chunk };
                    return next;
                });
                autoScroll();
            };

            es.addEventListener("done", () => {
                es.close();
                esRef.current = null;
                resolve(true);
            });

            es.addEventListener("error", (e) => {
                es.close();
                esRef.current = null;
                reject(new Error("stream error"));
            });

            es.onerror = () => {
                // network/parse errors end the stream
                es.close();
                esRef.current = null;
                reject(new Error("stream error"));
            };
        } catch (err) {
            reject(err);
        }
    });
}

async function handleSubmit(e) {
    e.preventDefault();
    const text = input.trim();
    if (!text || loading) return;

    // close any active stream before starting a new one
    if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
    }

    // push user message
    const userMessage = { sender: "user", text };
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setLoading(true);
    autoScroll();

    try {
        // try streaming first
        await sendStreaming(text);
    } catch {
        // fallback to non-streaming endpoint if SSE fails
        try {
            const reply = await sendNonStreaming(text);
            setMessages((prev) => [...prev, { sender: "bot", text: reply }]);
        } catch {
            setMessages((prev) => [
            ...prev,
            { sender: "bot", text: "Error talking to model. Try again later." },
            ]);
        }
    } finally {
        setLoading(false);
        autoScroll();
    }
}

return (
    <>
    <div style={styles.wrapper}>
        <div style={styles.chatBox} ref={listRef}>
        {messages.map((msg, index) => (
            <div
            key={index}
            style={{
                ...styles.message,
                alignSelf: msg.sender === "user" ? "flex-end" : "flex-start",
                backgroundColor: msg.sender === "user" ? "#434550" : "#1F2229",
                color: "white",
            }}
            >
            {msg.text}
            </div>
        ))}
        {loading && <div style={styles.thinking}>🤖 Typing...</div>}
        </div>

        <form onSubmit={handleSubmit} style={styles.form}>
        <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            style={styles.userInputBox}
            placeholder="Type your message..."
            disabled={loading}
        />
        <button type="submit" style={styles.button} disabled={loading}>
            {loading ? "Sending..." : "Send"}
        </button>
        </form>
    </div>
    </>
);
}

const styles = {
    wrapper: {
        display: "flex",
        flexDirection: "column",
        height: "80vh",        // full viewport height
        padding: "1rem",
        backgroundColor: "#1F2229", // same background as your chat
    },
    chatBox: {
        display: "flex",
        flexDirection: "column",
        gap: 10,
        height: "60vh",
        overflowY: "auto",
        padding: 10,
        border: "1px solid #1F2229",
        borderRadius: 8,
        background: "#1F2229",
        marginBottom: 10,
},
    message: {
        padding: 10,
        borderRadius: 16,
        maxWidth: "80%",
        whiteSpace: "pre-wrap",
    },
    form: {
        display: "flex",
        gap: 10,
    },
    userInputBox: {
        flex: 1,
        padding: 10,
        borderRadius: 8,
        border: "0px",
        backgroundColor: "#434550",
        color: "white",
        outline: "none",
    },
    button: {
        padding: "10px 20px",
        borderRadius: 8,
        border: "none",
        background: "#007bff",
        color: "white",
        cursor: "pointer",
    },
    thinking: {
        fontStyle: "italic",
        color: "#888",
        alignSelf: "flex-start",
    },
};