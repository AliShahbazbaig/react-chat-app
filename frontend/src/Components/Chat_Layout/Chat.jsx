// ChatWindow.jsx
import React, { useEffect, useState, useRef, useCallback } from "react";
import ChatUserInfo from "./ChatUserInfo";
import axios from "axios";

function ChatWindow({ conversationId, otherUserId }) {
  const [messages, setMessages] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [typingUsers, setTypingUsers] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [page, setPage] = useState(1);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const socketRef = useRef(null);
  const containerRef = useRef(null);
  const messagesEndRef = useRef(null);
  const typingTimeoutRef = useRef(null);

  const token = document.cookie.split("token=")[1]?.split(";")[0];

  // --------------------- Fetch current user ---------------------
  const fetchCurrentUser = async () => {
    try {
      const res = await axios.get("http://localhost:8000/api/profile/me/", {
        headers: { Authorization: `Bearer ${token}` },
      });
      setCurrentUser(res.data);
    } catch (err) {
      console.error("Error fetching current user:", err);
    }
  };

  // --------------------- Fetch older messages ---------------------
  const fetchOlderMessages = useCallback(async () => {
    if (!hasMore || loadingHistory) return;
    setLoadingHistory(true);

    try {
      const res = await axios.get(
        `http://localhost:8000/api/conversations/${conversationId}/messages/`,
        {
          headers: { Authorization: `Bearer ${token}` },
          params: { page },
        }
      );

      const newMessages = res.data.results.reverse();
      if (!res.data.next) setHasMore(false);

      const container = containerRef.current;
      const scrollHeightBefore = container?.scrollHeight || 0;

      setMessages((prev) => {
        const combined = [...newMessages, ...prev];
        const uniqueMessages = new Map();
        combined.forEach((msg) => uniqueMessages.set(msg.id, msg));
        return Array.from(uniqueMessages.values());
      });

      setPage((prev) => prev + 1);

      // Maintain scroll position
      if (container) {
        const scrollHeightAfter = container.scrollHeight;
        container.scrollTop = scrollHeightAfter - scrollHeightBefore;
      }

      // Mark read if user is at bottom
      markMessagesAsReadIfAtBottom();

    } catch (err) {
      console.error("Error fetching older messages:", err);
    } finally {
      setLoadingHistory(false);
    }
  }, [conversationId, page, hasMore, loadingHistory]);

  // --------------------- Scroll helpers ---------------------
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  const checkIfAtBottom = useCallback(() => {
    const container = containerRef.current;
    if (!container) return false;

    const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 20;
    setIsAtBottom(atBottom);
    return atBottom;
  }, []);

  // --------------------- Mark messages as read ---------------------
  const markMessagesAsReadIfAtBottom = useCallback(() => {
    const container = containerRef.current;
    if (!container || !currentUser) return;

    const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 20;
    if (!atBottom) return;

    const unreadMessageIds = messages
      .filter((m) => !m.is_read && m.sender_id !== currentUser.id)
      .map((m) => m.id);

    if (unreadMessageIds.length > 0 && socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ type: "mark_read", message_ids: unreadMessageIds }));
    }
  }, [messages, currentUser]);

  // --------------------- Send & Typing ---------------------
  const sendMessage = (msg) => {
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ type: "new_message", message: msg }));
    }
  };

  const sendTyping = (typing) => {
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ type: typing ? "typing_start" : "typing_stop" }));
    }
  };

  // --------------------- Scroll event ---------------------
  const handleScroll = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    if (container.scrollTop < 50) fetchOlderMessages();
    checkIfAtBottom();
    markMessagesAsReadIfAtBottom();
  }, [fetchOlderMessages, checkIfAtBottom, markMessagesAsReadIfAtBottom]);

  // --------------------- WebSocket ---------------------
  useEffect(() => {
    if (!currentUser || socketRef.current) return;

    const ws = new WebSocket(`ws://localhost:8000/ws/chat/direct/${conversationId}/?token=${token}`);
    socketRef.current = ws;

    ws.onopen = () => {
      console.log("WebSocket connected");
      setTimeout(() => markMessagesAsReadIfAtBottom(), 500);
    };
    ws.onclose = () => console.log("WebSocket disconnected");
    ws.onerror = (e) => console.error("WebSocket error", e);

    ws.onmessage = (event) => {
      let data;
      try { data = JSON.parse(event.data); } 
      catch { return; }

      if (!data.type) return;

      switch (data.type) {
        case "chat_message":
          setMessages((prev) => {
            if (prev.some((m) => m.id === data.id)) return prev;
            return [...prev, data];
          });
          // Always check if user is at bottom
          setTimeout(() => {
            if (checkIfAtBottom()) scrollToBottom();
            markMessagesAsReadIfAtBottom();
          }, 50);
          break;

        case "typing_event":
          if (data.user_id === currentUser.id) break;
          if (data.status === "start") {
            setTypingUsers((prev) =>
              prev.includes(data.user_name) ? prev : [...prev, data.user_name]
            );
          } else {
            setTypingUsers((prev) => prev.filter((n) => n !== data.user_name));
          }
          break;

        case "user_status":
          setOnlineUsers((prev) => {
            if (data.status === "online") return prev.includes(data.user_id) ? prev : [...prev, data.user_id];
            return prev.filter((id) => id !== data.user_id);
          });
          break;

        case "messages_read":
          setMessages((prev) =>
            prev.map((m) => data.message_ids.includes(m.id) ? { ...m, is_read: true } : m)
          );
          break;

        default:
          break;
      }
    };

    return () => {
      if (ws.readyState === WebSocket.OPEN) ws.close();
      socketRef.current = null;
      clearTimeout(typingTimeoutRef.current);
    };
  }, [conversationId, token, currentUser, scrollToBottom, checkIfAtBottom, markMessagesAsReadIfAtBottom]);

  // --------------------- React to new messages ---------------------
  useEffect(() => {
    if (isAtBottom) {
      markMessagesAsReadIfAtBottom();
    }
  }, [messages, isAtBottom, markMessagesAsReadIfAtBottom]);

  // --------------------- Initial load ---------------------
  useEffect(() => {
    fetchCurrentUser();
    fetchOlderMessages();
    // eslint-disable-next-line
  }, []);

  // --------------------- UI ---------------------
  return (
    <div
      ref={containerRef}
      style={{ height: "500px", overflowY: "auto", border: "1px solid #ccc", padding: "10px" }}
      onScroll={handleScroll}
    >
      <div className="flex-none border-b p-2 bg-white sticky top-0 z-10">

      <ChatUserInfo otherUserId={otherUserId} typingUsers={typingUsers}/>
      </div>
      {loadingHistory && <div style={{ textAlign: "center", padding: "10px" }}>Loading older messages...</div>}

      {messages.map((msg) => (
        <div 
          key={msg.id} 
          style={{ 
            marginBottom: "10px",
            backgroundColor: !msg.is_read && msg.sender_id !== currentUser?.id ? "#f0f8ff" : "transparent"
          }}
        >
          <b>
            {msg.sender_name}{" "}
            {onlineUsers.includes(msg.sender_id) && <span style={{ color: "green" }}>●</span>}
          </b>
          : {msg.message}
          <div style={{ fontSize: "0.8em", color: "#555" }}>
            {new Date(msg.timestamp).toLocaleTimeString()} 
            {msg.is_read && msg.sender_id === currentUser?.id && <span style={{ marginLeft: "5px" }}>✓✓</span>}
            {msg.is_read && msg.sender_id !== currentUser?.id && <span style={{ marginLeft: "5px" }}>✓</span>}
          </div>
        </div>
      ))}

      {typingUsers.length > 0 && (
        <div style={{ fontStyle: "italic", color: "#777" }}>
          {typingUsers.join(", ")} {typingUsers.length === 1 ? "is" : "are"} typing...
        </div>
      )}

      <div ref={messagesEndRef} />

      <input
        type="text"
        placeholder="Type a message..."
        style={{ width: "100%", marginTop: "10px", padding: "8px" }}
        onChange={(e) => {
          sendTyping(true);
          clearTimeout(typingTimeoutRef.current);
          typingTimeoutRef.current = setTimeout(() => sendTyping(false), 1500);
        }}
        onBlur={() => sendTyping(false)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target.value.trim()) {
            sendMessage(e.target.value);
            e.target.value = "";
            sendTyping(false);
            setTimeout(scrollToBottom, 100);
          }
        }}
      />
    </div>
  );
}

export default ChatWindow;
