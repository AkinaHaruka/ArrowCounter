"""URL patterns for classes and tasks."""
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import ArcheryClassViewSet, ArcheryTaskViewSet

router = DefaultRouter()
router.register("classes", ArcheryClassViewSet, basename="class")
router.register("tasks", ArcheryTaskViewSet, basename="task")

urlpatterns = [
    path("", include(router.urls)),
]
