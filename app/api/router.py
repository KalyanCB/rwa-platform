from fastapi import APIRouter

from app.api.v1 import (
    access, action_tracker, admin, approvals, assets, auth, dashboard, diesel, finance, glance, health, inlets, jobcards, maintenance, members,
    electricity, fire, gas, ppm, public, readings, softservices, stp, uploads, water,
)

api_router = APIRouter()
api_router.include_router(health.router, tags=["health"])
api_router.include_router(public.router, prefix="/public", tags=["public"])
api_router.include_router(auth.router, prefix="/auth", tags=["auth"])
api_router.include_router(admin.router, prefix="/admin", tags=["admin"])
api_router.include_router(assets.router, prefix="/admin", tags=["assets"])
api_router.include_router(maintenance.router, prefix="/admin", tags=["maintenance"])
api_router.include_router(water.router, prefix="/admin", tags=["water"])
api_router.include_router(water.report_router, prefix="/admin", tags=["water"])
api_router.include_router(readings.router, prefix="/admin", tags=["readings"])
api_router.include_router(inlets.router, prefix="/admin", tags=["inlets"])
api_router.include_router(dashboard.router, prefix="/admin", tags=["dashboard"])
api_router.include_router(uploads.router, prefix="/admin", tags=["uploads"])
api_router.include_router(members.router, prefix="/admin", tags=["members"])
api_router.include_router(access.router, prefix="/admin", tags=["access"])
api_router.include_router(approvals.router, prefix="/admin", tags=["approvals"])
api_router.include_router(softservices.router, prefix="/admin", tags=["softservices"])
api_router.include_router(action_tracker.router, prefix="/admin", tags=["action-tracker"])
api_router.include_router(finance.router, prefix="/admin", tags=["finance"])
api_router.include_router(electricity.router, prefix="/admin", tags=["electricity"])
api_router.include_router(stp.router, prefix="/admin", tags=["stp"])
api_router.include_router(fire.router, prefix="/admin", tags=["fire"])
api_router.include_router(gas.router, prefix="/admin", tags=["gas"])
api_router.include_router(diesel.router, prefix="/admin", tags=["diesel"])
api_router.include_router(glance.router, prefix="/admin", tags=["glance"])
api_router.include_router(jobcards.router, prefix="/admin", tags=["job-cards"])
api_router.include_router(ppm.router, prefix="/admin", tags=["ppm"])
