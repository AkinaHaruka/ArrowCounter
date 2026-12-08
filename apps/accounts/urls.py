"""URL patterns for accounts app."""
from django.urls import path

from .views import (
    AuthPublicKeyView,
    ChangePasswordView,
    CurrentUserView,
    LoginView,
    StatelessTokenRefreshView,
)

urlpatterns = [
    path("auth/public-key/", AuthPublicKeyView.as_view(), name="auth-public-key"),
    path("auth/login/", LoginView.as_view(), name="auth-login"),
    path("auth/token/refresh/", StatelessTokenRefreshView.as_view(), name="token-refresh"),
    path("auth/change-password/", ChangePasswordView.as_view(), name="auth-change-password"),
    path("users/me/", CurrentUserView.as_view(), name="current-user"),
]
