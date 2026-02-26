from django.contrib import admin
from .models import Conversation, Message, PersonalMessage,GroupParticipant
# Register your models here.
admin.site.register(Conversation)
admin.site.register(Message)
admin.site.register(PersonalMessage)
admin.site.register(GroupParticipant)