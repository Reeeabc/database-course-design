"""Create and reset application accounts without passing passwords in arguments."""

import argparse
import getpass
import os
import sys

from sqlalchemy import create_engine, text

from .security import MAX_PASSWORD_LENGTH, hash_password


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    upsert = commands.add_parser("upsert", help="Create an account or update its password and role")
    upsert.add_argument("username")
    upsert.add_argument("--role", choices=("admin", "viewer"), required=True)
    upsert.add_argument("--password-stdin", action="store_true")
    args = parser.parse_args()

    username = args.username.strip()
    if not username or len(username) > 50:
        parser.error("username must contain 1 to 50 characters")

    password = sys.stdin.readline().rstrip("\r\n") if args.password_stdin else getpass.getpass()
    if not 12 <= len(password) <= MAX_PASSWORD_LENGTH:
        parser.error(f"password must contain 12 to {MAX_PASSWORD_LENGTH} characters")

    password_hash = hash_password(password)
    database_url = os.getenv("ACCOUNT_DATABASE_URL", os.getenv("DATABASE_URL", "")).strip()
    if not database_url:
        parser.error("set ACCOUNT_DATABASE_URL to a database-owner connection before managing accounts")
    engine = create_engine(database_url, pool_pre_ping=True)
    with engine.begin() as connection:
        connection.execute(
            text(
                """
                INSERT INTO app_users (username, password_hash, role, is_active)
                VALUES (:username, :password_hash, :role, TRUE)
                ON CONFLICT (username) DO UPDATE SET
                    password_hash = EXCLUDED.password_hash,
                    role = EXCLUDED.role,
                    is_active = TRUE,
                    updated_at = now()
                """
            ),
            {"username": username, "password_hash": password_hash, "role": args.role},
        )
    print(f"Account '{username}' is ready with role '{args.role}'.")
    engine.dispose()


if __name__ == "__main__":
    main()
