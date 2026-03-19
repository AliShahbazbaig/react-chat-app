import React, { useState } from "react";
import axios from "axios";

function Create_Group({ close }) {

  const [users, setUsers] = useState([]);
  const [groupName, setGroupName] = useState("");
  const [selectedUsers, setSelectedUsers] = useState([]);
  const [search, setSearch] = useState("");

  const token = document.cookie
    .split("; ")
    .find((row) => row.startsWith("token="))
    ?.split("=")[1];

  // Search users
  const searchUsers = async (value) => {
    setSearch(value);

    if (!value.trim()) {
      setUsers([]);
      return;
    }

    try {
      const res = await axios.get(
        `http://127.0.0.1:8000/api/users/search/?q=${value}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );

      setUsers(res.data);
    } catch (err) {
      console.error(err);
    }
  };

  const toggleUser = (id) => {
    if (selectedUsers.includes(id)) {
      setSelectedUsers(selectedUsers.filter(u => u !== id));
    } else {
      setSelectedUsers([...selectedUsers, id]);
    }
  };

  const createGroup = async () => {

    if (!groupName) {
      alert("Enter group name");
      return;
    }

    try {
      await axios.post(
        "http://localhost:8000/api/groups/create/",
        {
          name: groupName,
          participants: selectedUsers
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      alert("Group Created!");
      close();

    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div>

      <h2>Create Group</h2>

      <input
        type="text"
        placeholder="Group name"
        value={groupName}
        onChange={(e) => setGroupName(e.target.value)}
      />

      <h3>Search Users</h3>

      <input
        type="text"
        placeholder="Search by name or email..."
        value={search}
        onChange={(e) => searchUsers(e.target.value)}
      />

      <h3>Select Participants</h3>

      {users.map(user => (
        <div key={user.id}>
          <label>
            <input
              type="checkbox"
              checked={selectedUsers.includes(user.id)}
              onChange={() => toggleUser(user.id)}
            />
            {user.first_name || user.email}
          </label>
        </div>
      ))}

      <br />

      <button onClick={createGroup}>Create Group</button>

      <button onClick={close} style={{ marginLeft: 10 }}>
        Cancel
      </button>

    </div>
  );
}

export default Create_Group;