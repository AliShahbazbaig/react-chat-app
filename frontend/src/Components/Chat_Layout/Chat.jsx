import React, { useEffect, useState, useRef } from "react";
import axios from "axios";

function ChatWindow({ conversationId }) {
  const [messages, setMessages] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [typingUsers, setTypingUsers] = useState([]);

  const socketRef = useRef(null);
  const messagesEndRef = useRef(null);
  const typingTimeoutRef = useRef(null);

  const MESSAGES_PER_PAGE = 20;
  const [page, setPage] = useState(1);

  const token = document.cookie.split("token=")[1]?.split(";")[0];

  // ---------------------
  // Fetch older messages
  // ---------------------
  const fetchOlderMessages = async () => {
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

      const newMessages = res.data.results;

      if (!res.data.next) setHasMore(false);

      setMessages((prev) => [...newMessages.reverse(), ...prev]);
      setPage((prev) => prev + 1);
    } catch (err) {
      console.error("Error fetching older messages:", err);
    } finally {
      setLoadingHistory(false);
    }
  };

  // ---------------------
  // Scroll to bottom
  // ---------------------
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  // ---------------------
  // Send message
  // ---------------------
  const sendMessage = (msg) => {
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(
        JSON.stringify({ type: "new_message", message: msg })
      );
    }
  };

  // ---------------------
  // Typing events
  // ---------------------
  const sendTyping = (typing) => {
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(
        JSON.stringify({
          type: typing ? "typing_start" : "typing_stop",
        })
      );
    }
  };

  // ---------------------
  // WebSocket connection
  // ---------------------
  useEffect(() => {
    const ws = new WebSocket(
      `ws://localhost:8000/ws/chat/${conversationId}/?token=${token}`
    );

    socketRef.current = ws;

    ws.onopen = () => console.log("WebSocket connected");
    ws.onclose = () => console.log("WebSocket disconnected");
    ws.onerror = (e) => console.error("WebSocket error", e);

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);

      switch (data.type) {
        case "new_message":
          setMessages((prev) => [...prev, data]);
          scrollToBottom();
          break;

        case "user_status":
          console.log(`${data.user_name} is ${data.status}`);
          break;

        case "typing":
          if (data.status === "start") {
            setTypingUsers((prev) =>
              prev.includes(data.user_name)
                ? prev
                : [...prev, data.user_name]
            );
          } else {
            setTypingUsers((prev) =>
              prev.filter((name) => name !== data.user_name)
            );
          }
          break;

        case "messages_read":
          console.log(`${data.reader_name} read messages:`, data.message_ids);
          break;

        default:
          console.warn("Unknown WebSocket event", data);
      }
    };

    return () => {
      ws.close();
      clearTimeout(typingTimeoutRef.current);
    };
  }, [conversationId, token]);

  // ---------------------
  // Initial load
  // ---------------------
  useEffect(() => {
    fetchOlderMessages();
  }, []);

  // ---------------------
  // UI
  // ---------------------
  return (
    <div
      style={{
        height: "500px",
        overflowY: "auto",
        border: "1px solid #ccc",
        padding: "10px",
      }}
      onScroll={(e) => {
        if (e.target.scrollTop === 0) fetchOlderMessages();
      }}
    >
      {loadingHistory && <div>Loading...</div>}

      {messages.map((msg) => (
        <div key={msg.id} style={{ marginBottom: "10px" }}>
          <b>{msg.sender_name}:</b> {msg.message}
          <div style={{ fontSize: "0.8em", color: "#555" }}>
            {new Date(msg.timestamp).toLocaleTimeString()}
          </div>
        </div>
      ))}

      {/* Typing indicator */}
      {typingUsers.length > 0 && (
        <div style={{ fontStyle: "italic", color: "#777" }}>
          {typingUsers.join(", ")} typing...
        </div>
      )}

      <div ref={messagesEndRef} />

      {/* Input */}
      <input
        type="text"
        placeholder="Type a message..."
        style={{ width: "100%", marginTop: "10px" }}
        onChange={(e) => {
          sendTyping(true);

          clearTimeout(typingTimeoutRef.current);
          typingTimeoutRef.current = setTimeout(() => {
            sendTyping(false);
          }, 1500);
        }}
        onBlur={() => sendTyping(false)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target.value.trim()) {
            sendMessage(e.target.value);
            e.target.value = "";
            sendTyping(false);
          }
        }}
      />
    </div>
  );
}

export default ChatWindow;
// export default ChatWindow;
// import React, { useEffect, useState, useRef } from "react";

// // Replace with your current user ID
// const CURRENT_USER_ID = 1;

// export default function Chat({ conversationId=1 }) {
//   const [messages, setMessages] = useState([]);
//   const [typingUsers, setTypingUsers] = useState([]);
//   const [onlineUsers, setOnlineUsers] = useState([]);
//   const [input, setInput] = useState("");

//   const socketRef = useRef(null);
//   const messagesEndRef = useRef(null);

//   // Connect to WebSocket
//   useEffect(() => {
//     const token = document.cookie.split("token=")[1]; // if using JWT

//     const wsScheme = window.location.protocol === "https:" ? "wss" : "ws";
//     const socket = new WebSocket(
//       `${wsScheme}://localhost:8000/ws/chat/${conversationId}/?token=${token}`
//     );

//     socketRef.current = socket;

//     socket.onopen = () => {
//       console.log("WebSocket CONNECTED");
//     };

//     socket.onclose = () => {
//       console.log("WebSocket DISCONNECTED");
//     };

//     socket.onmessage = (event) => {
//       const data = JSON.parse(event.data);
//       console.log("RAW DATA RECEIVED:", data);

//       switch (data.type) {
//         case "new_message":
//           setMessages((prev) => [...prev, data]);
//           scrollToBottom();
//           break;

//         case "typing":
//           handleTypingEvent(data);
//           break;

//         case "user_status":
//           handleUserStatus(data);
//           break;

//         case "messages_read":
//           handleReadReceipt(data);
//           break;

//         default:
//           console.warn("Unknown event type:", data.type);
//       }
//     };

//     return () => socket.close();
//   }, [conversationId]);

//   // Scroll to bottom
//   const scrollToBottom = () => {
//     messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
//   };

//   // Handle typing events
//   const handleTypingEvent = (data) => {
//     if (data.status === "start") {
//       setTypingUsers((prev) =>
//         prev.includes(data.user_name) ? prev : [...prev, data.user_name]
//       );
//     } else {
//       setTypingUsers((prev) =>
//         prev.filter((name) => name !== data.user_name)
//       );
//     }
//   };

//   // Handle user online/offline
//   const handleUserStatus = (data) => {
//     if (data.status === "online") {
//       setOnlineUsers((prev) =>
//         prev.includes(data.user_name) ? prev : [...prev, data.user_name]
//       );
//     } else {
//       setOnlineUsers((prev) =>
//         prev.filter((name) => name !== data.user_name)
//       );
//     }
//   };

//   // Handle read receipt
//   const handleReadReceipt = (data) => {
//     setMessages((prev) =>
//       prev.map((msg) =>
//         data.message_ids.includes(msg.id)
//           ? { ...msg, is_read: true }
//           : msg
//       )
//     );
//   };

//   // Send new message
//   const sendMessage = () => {
//     if (!input.trim()) return;

//     socketRef.current.send(
//       JSON.stringify({ type: "new_message", message: input })
//     );
//     setInput("");
//   };

//   // Send typing start/stop
//   const handleTyping = (typing) => {
//     socketRef.current.send(
//       JSON.stringify({ type: typing ? "typing_start" : "typing_stop" })
//     );
//   };

//   // Auto mark messages as read when chat loads
//   useEffect(() => {
//     const unreadIds = messages
//       .filter((msg) => msg.sender_id !== CURRENT_USER_ID && !msg.is_read)
//       .map((msg) => msg.id);

//     if (unreadIds.length > 0) {
//       socketRef.current.send(
//         JSON.stringify({ type: "mark_read", message_ids: unreadIds })
//       );
//     }
//   }, [messages]);

//   return (
//     <div style={{ border: "1px solid #ccc", padding: "10px", width: "400px" }}>
//       <h3>Conversation #{conversationId}</h3>
//       <div>
//         <strong>Online Users:</strong> {onlineUsers.join(", ")}
//       </div>
//       <div
//         style={{
//           height: "300px",
//           overflowY: "scroll",
//           border: "1px solid #eee",
//           margin: "10px 0",
//           padding: "5px",
//         }}
//       >
//         {messages.map((msg) => (
//           <div
//             key={msg.id}
//             style={{
//               textAlign: msg.sender_id === CURRENT_USER_ID ? "right" : "left",
//               marginBottom: "5px",
//             }}
//           >
//             <div>
//               <strong>{msg.sender_name}:</strong> {msg.message}
//             </div>
//             {msg.is_read && <small>✓ Read</small>}
//           </div>
//         ))}
//         <div ref={messagesEndRef} />
//       </div>
//       {typingUsers.length > 0 && (
//         <div>
//           <em>{typingUsers.join(", ")} is typing...</em>
//         </div>
//       )}
//       <input
//         type="text"
//         value={input}
//         onChange={(e) => {
//           setInput(e.target.value);
//           handleTyping(true);
//         }}
//         onBlur={() => handleTyping(false)}
//         onKeyDown={(e) => {
//           if (e.key === "Enter") sendMessage();
//         }}
//         placeholder="Type a message..."
//         style={{ width: "100%", padding: "5px" }}
//       />
//     </div>
//   );
// }