import React, { useEffect, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";

function Group_Header({ conversation_id }) {
  const [group, setGroup] = useState(null);
  const [loading, setLoading] = useState(true);

  const token = document.cookie.split("token=")[1]?.split(";")[0];

  useEffect(() => {
    async function fetchGroup() {
      try {
        const response = await axios.get(
          `http://localhost:8000/api/groups/${conversation_id}/overview/`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        setGroup(response.data);
      } catch (error) {
        console.error("Error fetching group:", error);
      } finally {
        setLoading(false);
      }
    }

    fetchGroup();
  }, [conversation_id, token]);

  if (loading) return <div>Loading...</div>;
  if (!group) return <div>No Group Found</div>;

  return (
    <Link
      to={`/groups/detail/${conversation_id}`}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "15px",
        padding: "10px 15px",
        margin: "10px 0",
        borderRadius: "10px",
        textDecoration: "none",
        color: "inherit",
        backgroundColor: "#f5f5f5",
        transition: "background-color 0.2s",
      }}
      onMouseEnter={e => (e.currentTarget.style.backgroundColor = "#e0e0e0")}
      onMouseLeave={e => (e.currentTarget.style.backgroundColor = "#f5f5f5")}
    >
      <img
        src={group.group_image || "https://via.placeholder.com/50"}
        alt={group.group_name}
        style={{
          width: 50,
          height: 50,
          borderRadius: "50%",
          objectFit: "cover",
        }}
      />
      <div>
        <h3 style={{ margin: 0 }}>{group.group_name}</h3>
        <span style={{ fontSize: "0.8em", color: "#666" }}>
          {group.participants.length} participants
        </span>
      </div>
    </Link>
  );
}

export default Group_Header;