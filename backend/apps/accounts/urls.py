"""URL patterns for accounts app."""
from django.urls import path

from .views import (
    CurrentUserView,
    StatelessTokenRefreshView,
    UserAvatarUploadView,
    WeChatLoginView,
)

urlpatterns = [
    path("auth/wechat-login/", WeChatLoginView.as_view(), name="wechat-login"),
    path("auth/token/refresh/", StatelessTokenRefreshView.as_view(), name="token-refresh"),
    path("users/me/", CurrentUserView.as_view(), name="current-user"),
    path("users/me/avatar/", UserAvatarUploadView.as_view(), name="user-avatar-upload"),
]
