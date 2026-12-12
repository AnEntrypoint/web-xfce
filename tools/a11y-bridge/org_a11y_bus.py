"""Owns org.a11y.Bus on the session bus and serves org.a11y.Status (IsEnabled, ScreenReaderEnabled).

start.sh runs this with the accessibility bus address as its only argument.
"""
import asyncio
import sys

from dbus_next import BusType, PropertyAccess
from dbus_next.aio import MessageBus
from dbus_next.service import ServiceInterface, dbus_property, method

A11Y_ADDRESS = sys.argv[1]


class AccessibilityBus(ServiceInterface):
    def __init__(self):
        super().__init__("org.a11y.Bus")

    @method()
    def GetAddress(self) -> "s":
        return A11Y_ADDRESS


class Status(ServiceInterface):
    def __init__(self):
        super().__init__("org.a11y.Status")
        self._enabled = True
        self._screen_reader = False

    @dbus_property(access=PropertyAccess.READWRITE)
    def IsEnabled(self) -> "b":
        return self._enabled

    @IsEnabled.setter
    def IsEnabled(self, value: "b"):
        self._enabled = value

    @dbus_property(access=PropertyAccess.READWRITE)
    def ScreenReaderEnabled(self) -> "b":
        return self._screen_reader

    @ScreenReaderEnabled.setter
    def ScreenReaderEnabled(self, value: "b"):
        self._screen_reader = value


async def main():
    bus = await MessageBus(bus_type=BusType.SESSION).connect()
    bus.export("/org/a11y/bus", AccessibilityBus())
    bus.export("/org/a11y/bus", Status())
    print("request_name", await bus.request_name("org.a11y.Bus"), flush=True)
    await asyncio.Future()


asyncio.run(main())
