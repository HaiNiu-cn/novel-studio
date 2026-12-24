import asyncio


def main() -> None:
    from .client import run_bridge
    asyncio.run(run_bridge())


if __name__ == "__main__":
    main()
