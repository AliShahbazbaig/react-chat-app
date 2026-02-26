import React,{useState,useEffect} from "react";
import axios from "axios";

function ChatUserInfo({ otherUserId, typingUsers }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const token = document.cookie.split("token=")[1]?.split(";")[0];

  useEffect(() => {
    const fetchUser = async () => {
      try {
        const res = await axios.get(
          `http://127.0.0.1:8000/api/profile/${otherUserId}/`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        setUser(res.data);
      } catch (err) {
        setUser(null);
      } finally {
        setLoading(false);
      }
    };
    fetchUser();
  }, [otherUserId]);

  if (loading) return <p>Loading...</p>;
  if (!user) return <p>Failed to load user</p>;

  const isTyping = typingUsers.includes(user.first_name); // or user.id if you track by ID

  return (
    <div className="flex items-center p-2 border-b border-gray-200">
      <img
        src={user.image_url || "https://placehold.co/600x400/black/white"}
        alt="Profile"
        className="w-10 h-10 rounded-full border-2 border-blue-500"
      />
      <div className="ml-2">
        <p className="font-semibold">{user.first_name} {user.last_name}</p>
        <p className="text-sm text-gray-500">
          {isTyping ? "Typing..." : user.is_online ? "Online" : "Offline"}
        </p>
      </div>
    </div>
  );
}
export default ChatUserInfo;