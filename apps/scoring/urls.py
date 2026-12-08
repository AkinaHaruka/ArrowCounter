"""URL patterns for scoring sessions and personal statistics."""
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import ScoringSessionViewSet, UserStatsView

router = DefaultRouter()
router.register("sessions", ScoringSessionViewSet, basename="session")

urlpatterns = [
    path("", include(router.urls)),
    path("stats/me/", UserStatsView.as_view(), name="user-stats"),
]
