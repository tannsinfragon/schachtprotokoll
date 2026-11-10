#!/bin/sh
# Erzeugt eine lokale Zertifizierungsstelle und ein Serverzertifikat für die angegebene IP oder den Hostnamen.
# Aufruf: docker/zertifikat.sh 192.168.1.20
# Auf dem Tablet muss docker/certs/ca.crt als vertrauenswürdige Zertifizierungsstelle installiert werden,
# sonst registriert der Browser keinen Service Worker.
set -e
HOST="${1:?IP-Adresse oder Hostname des Rechners angeben}"
cd "$(dirname "$0")"
mkdir -p certs && cd certs
openssl req -x509 -newkey rsa:2048 -nodes -days 365 -keyout ca.key -out ca.crt -subj "/CN=Schachtprotokoll Test CA"
openssl req -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj "/CN=$HOST"
printf "subjectAltName=IP:%s,DNS:localhost\nbasicConstraints=CA:FALSE\n" "$HOST" > san.ext
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 365 -extfile san.ext -out server.crt
rm server.csr san.ext
echo "Fertig: docker/certs/ca.crt aufs Tablet installieren, dann https://$HOST:8443 öffnen."
