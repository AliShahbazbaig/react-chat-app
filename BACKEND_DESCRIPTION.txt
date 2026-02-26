================================================================================
                    REACT CHAT APP - BACKEND ARCHITECTURE
                           COMPREHENSIVE DOCUMENTATION
================================================================================

PROJECT OVERVIEW
================================================================================
The React Chat App backend is a Django-based real-time chat application that 
supports both direct messaging and group conversations. It uses Django Channels 
for WebSocket communication, Redis for channel layers, SQLite for data persistence, 
and JWT for authentication.

Technology Stack:
- Framework: Django 6.0.2 (REST Framework)
- Real-time Communication: Django Channels 4.3.2 with WebSocket support
- Message Queue: Channels Redis 4.3.0
- Database: SQLite3
- Authentication: JWT (PyJWT)
- API Server: Daphne (ASGI server)
- CORS Support: django-cors-headers
- Utilities: DRF (Django REST Framework), Autobahn


DIRECTORY STRUCTURE
================================================================================

backend/
├── accounts/              # User authentication and profile management
│   ├── models.py         # User model and custom UserManager
│   ├── views.py          # Authentication endpoints (login, register, profile)
│   ├── serializers.py    # User data serialization (Login, User serializers)
│   ├── tokenauthentication.py  # JWT authentication implementation
│   ├── admin.py          # Django admin configuration
│   ├── apps.py           # App configuration
│   ├── tests.py          # Unit tests
│   └── migrations/       # Database migrations
│
├── chats/                 # Chat messaging functionality
│   ├── models.py         # Message, Conversation, PersonalMessage models
│   ├── views.py          # Chat API endpoints (GET/POST messages, manage groups)
│   ├── consumers.py      # WebSocket consumer for real-time chat
│   ├── serializers.py    # Chat data serialization
│   ├── channels_middleware.py  # WebSocket middleware for auth
│   ├── route.py          # WebSocket routing configuration
│   ├── admin.py          # Django admin configuration
│   ├── apps.py           # App configuration
│   ├── tests.py          # Unit tests
│   └── migrations/       # Database migrations
│
├── backend/               # Main project configuration
│   ├── settings.py       # Django settings (database, apps, middleware, channels)
│   ├── urls.py           # Main URL router for all API endpoints
│   ├── asgi.py           # ASGI configuration for Channels
│   ├── wsgi.py           # WSGI configuration (not used in dev, using ASGI)
│   └── __init__.py
│
├── manage.py             # Django management script
├── db.sqlite3            # SQLite database file
└── requirments.txt       # Python dependencies


CORE COMPONENTS
================================================================================

1. AUTHENTICATION SYSTEM (accounts/)
================================================================================

User Model (accounts/models.py):
- Custom user model extending AbstractBaseUser and PermissionsMixin
- Fields:
  * email (unique, primary authentication field)
  * first_name, last_name (user profile info)
  * image_url (profile picture URL)
  * description (user bio/status)
  * is_online (tracks online status)
  * last_seen (timestamp of last activity)
  * is_active, is_superuser (account status flags)
- Custom UserManager with create_user() and create_superuser() methods

Authentication Views (accounts/views.py):
- login() [POST /api/login/]
  * Validates email/password credentials
  * Generates JWT token
  * Updates user's is_online and last_seen fields
  * Returns token and user data
  
- register_user() [POST /api/register/]
  * Creates new user account
  * Validates input data using UserSerializer
  * Returns created user data
  
- UserDetailView (GET/PUT/DELETE /api/profile/, /api/profile/update/, /api/profile/delete/)
  * Retrieve, update, or delete user profile
  * Requires authenticated access
  * Enforces permission checks (users can only access their own profile)
  * Updates is_online and last_seen on every access

JWT Authentication (accounts/tokenauthentication.py):
- Custom JWT authentication class
- Generates tokens with user payload
- Validates tokens for protected endpoints


2. MESSAGING SYSTEM (chats/)
================================================================================

Database Models (chats/models.py):

PersonalMessage:
- Direct 1-to-1 message model
- Fields:
  * sender (ForeignKey to User)
  * receiver (ForeignKey to User)
  * message (text content)
  * timestamp (auto-created)
  * is_read (read status flag)
- Optimized with database indexes on (sender, receiver) and timestamp
- Ordered by timestamp descending for quick retrieval

Conversation:
- Unified model for both direct and group conversations
- Type: CONVERSATION_TYPES = [('direct', 'Direct Message'), ('group', 'Group Chat')]
- Direct Conversation Fields:
  * user1, user2 (the two participants)
  * unread_count_user1, unread_count_user2 (unread message counts)
  * Enforces uniqueness constraint: only one conversation per user pair
  * Auto-sorts users by ID for consistent pairing
  
- Group Conversation Fields:
  * name (group name, must be unique)
  * created_by (creator ForeignKey to User)
  * participants (ManyToMany relationship to Users)
  
- Shared Metadata:
  * last_message (cached for quick access)
  * last_message_time (timestamp of last message)
  * last_message_sender (who sent the last message)
  * created_at (conversation creation time)
  
- Key Methods:
  * get_or_create_direct(user_a, user_b) - Get or create direct conversation
  * get_other_user(user) - Get the other participant in direct chat
  * increment_unread_for_receiver(sender) - Increment unread count
  * reset_unread_for_user(user) - Mark all messages as read for user
  * get_group_unread_count(user) - Get unread count for group
  * increment_group_unread_for_all(sender) - Increment all except sender
  * reset_group_unread_for_user(user) - Reset group unread for user

Message:
- Messages in conversations (both direct and group support via Conversation)
- Fields:
  * conversation (ForeignKey to Conversation)
  * sender (ForeignKey to User)
  * text (message content)
  * is_read (single read flag)
  * read_by (ManyToMany to track per-user reads in groups)
  * timestamp (auto-created, auto-updated)
- Automatically updates conversation's last_message metadata on save()
- Indexed by conversation and timestamp for efficient querying

GroupParticipant:
- Tracks per-user state in group conversations
- Fields:
  * conversation (ForeignKey to Conversation/Group)
  * user (ForeignKey to User)
  * unread_count (messages unread by this user)
  * last_read (timestamp of last read action)
- Enforces unique_together constraint (one entry per user per group)


REST API Endpoints (chats/views.py):
================================================================================

USER ENDPOINTS:
- GET /api/user/
  * Returns current authenticated user's data
  * Requires authentication
  
- GET /api/users/
  * Lists all users except current user
  * Paginated (10 per page)
  * Requires authentication
  
- GET /api/users/search/?q=<search_term>
  * Searches users by email, first_name, or last_name
  * Returns up to 10 results
  * Requires authentication

DIRECT CONVERSATION ENDPOINTS:
- GET /api/my/conversations/
  * Returns all direct conversations for current user
  * Ordered by last message time (newest first)
  * Includes other user info and last message preview
  * Requires authentication
  
- GET /api/chats/
  * Similar to my/conversations, returns unread counts
  * Requires authentication
  
- GET /api/chats/unread/
  * Returns total unread message count across all conversations
  * Requires authentication
  
- GET /api/conversations/<user_id>/
  * Gets or creates a direct conversation with specified user
  * Prevents creating conversation with self
  * Returns conversation_id and created status
  * Requires authentication
  
- GET /api/conversations/<conversation_id>/messages/
  * Retrieves all messages in a direct conversation
  * Paginated (20 per page)
  * Enforces permission check (user must be participant)
  * Requires authentication
  
- POST /api/conversations/<conversation_id>/read/
  * Marks all unread messages in conversation as read
  * Resets unread counter for the user
  * Requires authentication
  
- POST /api/messages/<user_id>/send/
  * Sends direct message to specified user
  * Creates PersonalMessage and updates Conversation metadata
  * Increments receiver's unread count
  * Returns created message with timestamp
  * Requires authentication
  
- DELETE /api/messages/<message_id>/
  * Deletes a direct message
  * Only message sender can delete
  * Requires authentication

GROUP MANAGEMENT ENDPOINTS:
- POST /api/groups/create/
  * Creates new group conversation
  * Payload: name, initial participants list
  * Creator is automatically added as admin
  * Requires authentication
  
- POST /api/groups/<conversation_id>/add/
  * Adds participants to existing group
  * Only group creator/admin can add
  * Requires authentication
  
- DELETE /api/groups/<conversation_id>/remove/<user_id>/
  * Removes participant from group
  * Only group creator/admin can remove
  * Requires authentication
  
- DELETE /api/groups/<conversation_id>/delete/
  * Deletes entire group conversation
  * Only group creator can delete
  * Cascades to delete all messages and participant records
  * Requires authentication

GROUP LIST ENDPOINTS:
- GET /api/groups/my/
  * Returns all group conversations user is member of
  * Includes unread counts per group
  * Requires authentication

GROUP MESSAGE ENDPOINTS:
- GET /api/groups/<conversation_id>/messages/
  * Retrieves all messages in group conversation
  * Paginated (20 per page)
  * Enforces permission check (user must be member)
  * Tracks read receipts via read_by ManyToMany
  * Requires authentication
  
- POST /api/groups/<conversation_id>/send/
  * Sends message to group
  * Updates conversation metadata
  * Increments unread_count for all other members
  * Creates Message with read_by tracking
  * Requires authentication
  
- DELETE /api/groups/<conversation_id>/messages/<message_id>/
  * Deletes message from group
  * Only sender can delete
  * Requires authentication
  
- POST /api/groups/<conversation_id>/read/
  * Marks all group messages as read for current user
  * Updates GroupParticipant.unread_count and last_read
  * Requires authentication


3. WEBSOCKET REAL-TIME COMMUNICATION (chats/consumers.py)
================================================================================

ChatConsumer (AsyncWebsocketConsumer):
- Handles WebSocket connections for real-time messaging
- Location: ws://localhost/ws/chat/<conversation_id>/

Connection Flow:
1. connect() - Validates user authentication and conversation access
   * Checks if user is authenticated (rejects AnonymousUser)
   * Extracts conversation_id from URL route
   * Verifies user is member of conversation
   * Adds user to chat_<conversation_id> group
   * Broadcasts user_status "online" message to group
   * Accepts connection

2. disconnect() - Cleanup on WebSocket close
   * Removes user from group
   * Broadcasts user_status "offline" message
   * Logs disconnect event

3. receive() - Processes incoming WebSocket messages
   * Parses JSON message
   * Routes based on message "type" field:
     - "new_message" → handle_new_message()
     - "typing_start" / "typing_stop" → handle_typing()
     - "mark_read" → handle_mark_read()

Event Handlers:

handle_new_message(data):
- Saves message to database via save_message()
- Broadcasts chat_message event to group with:
  * message_id, text, sender_id, sender_name
  * timestamp (ISO format)
  * conversation_id

handle_typing(event_type):
- Broadcasts typing_event to group with:
  * status: "start" or "stop"
  * user_id, user_name

handle_mark_read(data):
- Marks specified message IDs as read
- Broadcasts read_receipt event to group with:
  * message_ids, reader_id, reader_name

WebSocket Event Types (sent to clients):

chat_message:
{
  "type": "chat_message",
  "message_id": <int>,
  "message": "<text>",
  "sender_id": <int>,
  "sender_name": "<name>",
  "timestamp": "<ISO datetime>",
  "conversation_id": <int>
}

typing_event:
{
  "type": "typing_event",
  "status": "start|stop",
  "user_id": <int>,
  "user_name": "<name>"
}

read_receipt:
{
  "type": "read_receipt",
  "message_ids": [<int>, ...],
  "reader_id": <int>,
  "reader_name": "<name>"
}

user_status:
{
  "type": "user_status",
  "status": "online|offline",
  "user_id": <int>,
  "user_name": "<name>"
}

Channel Layer Configuration:
- Backend: Channels Redis (Redis for message queueing)
- Configuration: connects to localhost:6379 (default Redis port)
- Channel groups: chat_<conversation_id> for each conversation
- Enables real-time message distribution across multiple server instances


4. CONFIGURATION (backend/)
================================================================================

Settings (backend/settings.py):

Installed Apps:
- django.contrib.admin, auth, contenttypes, sessions
- daphne (ASGI server)
- rest_framework (for REST APIs)
- channels (WebSocket support)
- corsheaders (CORS handling)
- accounts (user authentication)
- chats (messaging)

Middleware Stack:
- CorsMiddleware (CORS handling first)
- SecurityMiddleware
- SessionMiddleware
- CsrfViewMiddleware
- AuthenticationMiddleware
- MessageMiddleware
- ClickJackingMiddleware

Authentication:
- Custom User Model: AUTH_USER_MODEL = 'accounts.User'
- Default Auth Class: JWTAuthentication from accounts.tokenauthentication

CORS Configuration:
- CORS_ALLOW_ALL_ORIGINS = True (accepts requests from any origin)
- CORS_ALLOW_CREDENTIALS = True (allows cookies/auth headers)

Database:
- Engine: sqlite3 (SQLite)
- Location: BASE_DIR / 'db.sqlite3'

ASGI Application:
- ASGI_APPLICATION = "backend.asgi.application"
- Enables WebSocket and async request handling

Channel Layers:
- Backend: channels_redis.core.RedisChannelLayer
- Redis Server: 127.0.0.1:6379
- Used for inter-process communication and group messaging

REST Framework:
- Default authentication: JWTAuthentication

URL Routing (backend/urls.py):

Authentication Routes:
- POST /api/register/ → register_user()
- POST /api/login/ → login()
- GET/PUT/DELETE /api/profile/ → UserDetailView
- GET/PUT/DELETE /api/profile/update/ → UserDetailView
- GET/PUT/DELETE /api/profile/delete/ → UserDetailView

User Routes:
- GET /api/user/ → get_current_user()
- GET /api/users/ → get_user_list()
- GET /api/users/search/ → search_users()

Conversation Routes:
- GET /api/my/conversations/ → my_conversation_users()
- GET /api/chats/ → get_chats()
- GET /api/chats/unread/ → unread_count()
- GET /api/conversations/<user_id>/ → get_or_create_conversation()
- GET /api/conversations/<conversation_id>/messages/ → get_conversation_messages_direct()
- POST /api/conversations/<conversation_id>/read/ → mark_conversation_read()

Message Routes:
- POST /api/messages/<user_id>/send/ → send_message_direct()
- DELETE /api/messages/<message_id>/ → delete_message()

Group Routes:
- POST /api/groups/create/ → create_group()
- POST /api/groups/<conversation_id>/add/ → add_group_participants()
- DELETE /api/groups/<conversation_id>/remove/<user_id>/ → remove_group_participant()
- DELETE /api/groups/<conversation_id>/delete/ → delete_group()
- GET /api/groups/my/ → user_groups()
- GET /api/groups/<conversation_id>/messages/ → get_group_message()
- POST /api/groups/<conversation_id>/send/ → send_group_message()
- DELETE /api/groups/<conversation_id>/messages/<message_id>/ → delete_group_message()
- POST /api/groups/<conversation_id>/read/ → mark_group_read()


DATA SERIALIZATION
================================================================================

accounts/serializers.py:

UserSerializer:
- Serializes User model for registration and profile display
- Read-only fields: is_online, last_seen, id
- Write-only fields: password
- Create method: Uses UserManager.create_user() for hashing password
- Fields: email, password, first_name, last_name, image_url, description,
          is_online, last_seen, id

LoginSerializer:
- Handles login request validation
- Validates: email, password (required)
- Custom validate() method:
  * Authenticates user with email/password
  * Checks user is active
  * Returns user in context for token generation
- Read-only fields: id, first_name, last_name, image_url, description, is_active

chats/serializers.py:

UserGetSerializer:
- Serializes User for display in chat/message contexts
- Fields: id, email, first_name, last_name, image_url, description,
          is_online, last_seen

MessageSerializer:
- Serializes Message objects
- Nested UserSerializer for sender field
- Fields: id, sender (nested), text, is_read, timestamp, conversation

ConversationSerializer:
- Full conversation serialization
- Nested User serializers for participants
- Fields: All conversation fields including participants

ConversationListSerializer:
- Optimized for listing conversations (less data)
- Includes other_user info and unread count
- Used by my_conversation_users() endpoint

PersonalMessageSerializer:
- Serializes PersonalMessage objects
- Nested UserSerializer for sender/receiver
- Fields: id, sender, receiver, message, timestamp, is_read


REQUEST/RESPONSE PATTERNS
================================================================================

Authentication Flow:
1. User calls POST /api/register/ with email, password, profile data
   Response: User object with id, email, profile fields
   
2. User calls POST /api/login/ with email, password
   Response: {token: "jwt_token", user: {user_data}}
   
3. Client stores JWT token and includes in Authorization header:
   Headers: {"Authorization": "Bearer <jwt_token>"}

Direct Message Flow:
1. User calls GET /api/conversations/<user_id>/ to get/create conversation
   Response: {conversation_id: <int>, created: true|false}
   
2. User calls POST /api/messages/<user_id>/send/ with {message: "text"}
   Response: {id, sender, receiver, message, timestamp, is_read}
   
3. WebSocket connection: ws://chat/<conversation_id>/
   Client sends: {type: "new_message", message: "text"}
   Server broadcasts to all connected clients in group

Group Flow:
1. Creator calls POST /api/groups/create/ with {name, participants: []}
   Response: {conversation_id, name, created_by}
   
2. Members connect to WebSocket: ws://chat/<conversation_id>/
   
3. Member sends: {type: "new_message", message: "text"}
   Server creates Message with read_by tracking
   Broadcasts to all members


SECURITY CONSIDERATIONS
================================================================================

Authentication:
- JWT tokens using custom JWTAuthentication class
- User model uses password hashing via set_password()
- Debug mode disabled in production

Authorization:
- Permission classes enforce IsAuthenticated on protected endpoints
- Conversation access checks ensure user is participant
- PermissionDenied exceptions for unauthorized access
- Email-only authentication (no username field)

Data Protection:
- CSRF tokens for form submissions
- Password fields marked write_only in serializers
- Passwords never returned in API responses

Database:
- Indexed queries for performance (conversation, timestamp)
- Unique constraints prevent duplicate conversations/groups
- Database-level foreign key constraints

CORS Security:
- Note: CORS_ALLOW_ALL_ORIGINS = True in current config
- Production should restrict to specific origins
- CORS_ALLOW_CREDENTIALS allows authenticated requests


PERFORMANCE OPTIMIZATIONS
================================================================================

Database Indexes:
- PersonalMessage: (sender, receiver), (timestamp)
- Conversation: (user1, user2), (last_message_time)
- Message: (conversation, -timestamp)

Query Optimization:
- select_related() for ForeignKey fields
- prefetch_related() for ManyToMany (where applicable)
- Database transactions (@transaction.atomic)

Pagination:
- REST endpoints use PageNumberPagination
- Default page size: 10-20 items per page efficiently

Redis Channel Layer:
- Enables horizontal scaling (multiple server instances)
- Efficient message distribution via Channel groups
- Reduces database load for real-time events

Caching:
- Conversation metadata (last_message, last_message_time) cached in model
- Reduces queries when retrieving conversation lists


FUTURE ENHANCEMENT OPPORTUNITIES
================================================================================

1. Media Sharing
   - Add file/image upload support to messages
   - Store file metadata and URLs

2. Message Reactions
   - Add emoji reactions to messages
   - ManyToMany relationship for reaction tracking

3. Message Editing
   - Add edited timestamp and edited content tracking
   - Broadcast edit events via WebSocket

4. Read Receipts (Enhancement)
   - Implement per-user read receipts for direct messages
   - Currently only for groups

5. Typing Indicators
   - Current WebSocket support exists, frontend needs implementation

6. User Status
   - Current online/offline support, could add custom statuses

7. Message Deletion Timestamp
   - Show "message deleted" instead of actual deletion
   - Add soft delete with timestamp

8. Search Functionality
   - Full-text search across all messages
   - Add search index for better performance

9. Message Pinning
   - Allow pinning important messages
   - Track pinned status in Message model

10. User Blocking
    - Implement user blocking feature
    - Prevent blocked users from messaging/seeing status

11. Database Optimization
    - Migration from SQLite to PostgreSQL for production
    - Add connection pooling (PgBouncer)

12. Monitoring and Analytics
    - Message statistics (count, avg response time)
    - User activity tracking and dashboards


SETUP AND DEPLOYMENT NOTES
================================================================================

Development Setup:
1. Create Python virtual environment in /env directory
2. Install dependencies: pip install -r requirements.txt
3. Run migrations: python manage.py migrate
4. Start Daphne server: daphne -b 0.0.0.0 -p 8000 backend.asgi:application
5. Ensure Redis running on localhost:6379

Running Tests:
- python manage.py test

Creating Superuser:
- python manage.py createsuperuser --email admin@example.com

Database Reset (Development):
- Delete db.sqlite3
- Run: python manage.py migrate

Debugging:
- Django Debug mode is ON (DEBUG=True in settings.py)
- Logging enabled for WebSocket operations
- Check console for connection/message errors

Production Considerations:
- Set DEBUG=False
- Change SECRET_KEY to random value
- Set proper ALLOWED_HOSTS
- Use environment variables for sensitive config
- Replace SQLite with PostgreSQL
- Set CORS_ALLOWED_ORIGINS to specific domains
- Use Gunicorn/uWSGI with reverse proxy (Nginx, Apache)
- Enable HTTPS/WSS
- Configure proper static file serving
- Set up error tracking (Sentry, etc.)


COMMON WORKFLOWS
================================================================================

Starting a Direct Conversation:
1. Frontend calls GET /api/conversations/<user_id>/
2. Receives conversation_id from response
3. Component renders conversation UI with that ID
4. Manages WebSocket connection to ws://chat/<conversation_id>/

Discovering Unread Messages:
1. GET /api/chats/ returns conversation list with unread_count for each
2. GET /api/chats/unread/ returns total unread count
3. After reading messages:
   - Manually: POST /api/conversations/<conversation_id>/read/
   - Automatic: WebSocket client sends {type: "mark_read", message_ids: []}

Creating and Managing Groups:
1. POST /api/groups/create/ with {name, participants: [user_ids]}
2. Get response with conversation_id
3. POST /api/groups/<conversation_id>/add/ with {user_ids} to add members
4. DELETE /api/groups/<conversation_id>/remove/<user_id>/ to remove
5. Members can query GET /api/groups/my/ to see their groups
6. DELETE /api/groups/<conversation_id>/delete/ to remove group (creator only)

Sending Group Messages:
1. Connect WebSocket to ws://chat/<group_conversation_id>/
2. Send {type: "new_message", message: "text"}
3. Server creates Message with conversation_type='group'
4. Increments unread_count for all non-sender members
5. Broadcasts chat_message to all members
6. Clients show typing indicators via {type: "typing_start"/"typing_stop"}

User Status and Presence:
1. is_online flag updated on login and profile access
2. User connected to WebSocket broadcasts user_status "online"
3. User disconnected broadcasts user_status "offline"
4. last_seen timestamp updated on server for presence tracking


END OF BACKEND DOCUMENTATION
================================================================================
This document provides a comprehensive overview of the React Chat App backend
architecture, components, API endpoints, and functionality. For more details on
specific implementations, refer to the source code files mentioned throughout
this document.

Document Generated: February 2026
Version: 1.0
