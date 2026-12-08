"""Root URL configuration for DHUArrow."""
from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.db import connection
from django.http import JsonResponse
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from apps.common.views import SystemInitView

admin.site.site_header = "DHUArrow 射箭计分管理后台"
admin.site.site_title = "DHUArrow 后台"
admin.site.index_title = "射箭课程与成绩管理"


def health_check(request):
    payload = {"status": "ok", "service": "dhuarrow-backend"}
    if request.GET.get("db") in ("1", "true", "yes"):
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
            payload["database"] = "ok"
        except Exception:
            payload["status"] = "error"
            payload["database"] = "error"
            return JsonResponse(payload, status=503)
    return JsonResponse(payload)


urlpatterns = [
    path("health/", health_check, name="health-check"),
    path("admin/", admin.site.urls),
    path("api/schema/", SpectacularAPIView.as_view(), name="api-schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="api-schema"), name="api-docs"),
    path("api/v1/system/init/", SystemInitView.as_view(), name="system-init"),
    path("api/v1/", include("apps.accounts.urls")),
    path("api/v1/", include("apps.classes.urls")),
    path("api/v1/", include("apps.scoring.urls")),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
