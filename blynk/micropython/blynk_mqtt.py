"""
Blynk Cloud MQTT client for MicroPython (ESP32).
Modeled on https://github.com/Blynk-Technologies/Blynk-MQTT-Samples/tree/main/MicroPython

Uses standard MicroPython `umqtt.simple` (`mip.install("umqtt.simple")`) with
Blynk.Cloud MQTT v3.1.1 auth:
  - username: "device"
  - password: BLYNK_AUTH_TOKEN
  - publish datastream topic: "ds/<DatastreamName or VirtualPin>" (e.g. "ds/v0")
"""

import ssl

try:
    from umqtt.simple import MQTTClient
except ImportError:
    MQTTClient = None  # Allows syntax check on desktop Python


class BlynkMQTTClient:
    def __init__(
        self,
        auth_token: str,
        broker: str = "blynk.cloud",
        port: int = 8883,
        use_tls: bool = True,
        client_id: str = "seal-esp32",
    ):
        self.auth_token = auth_token
        self.broker = broker
        self.port = port if use_tls else 1883
        self.use_tls = use_tls
        self.client_id = client_id
        self.client = None
        self.connected = False

    def connect(self):
        if MQTTClient is None:
            raise RuntimeError("umqtt.simple is required on MicroPython (install via mip.install('umqtt.simple')).")

        ssl_params = {}
        if self.use_tls:
            ssl_params = {"server_hostname": self.broker}

        self.client = MQTTClient(
            client_id=self.client_id,
            server=self.broker,
            port=self.port,
            user="device",
            password=self.auth_token,
            keepalive=45,
            ssl=self.use_tls,
            ssl_params=ssl_params,
        )
        self.client.set_callback(self._on_message)
        self.client.connect()
        self.client.subscribe(b"downlink/#")
        self.connected = True

    def _on_message(self, topic: bytes, msg: bytes):
        topic_str = topic.decode("utf-8", "ignore")
        msg_str = msg.decode("utf-8", "ignore")
        if topic_str == "downlink/redirect":
            print("[Blynk MQTT] Redirect requested:", msg_str)
        elif topic_str == "downlink/diag":
            print("[Blynk MQTT] Diag:", msg_str)

    def publish_pin(self, pin_or_name: str, value):
        """Publishes a single datastream reading to Blynk.Cloud MQTT (`ds/<pin>`)."""
        if not self.connected or self.client is None or value is None:
            return
        topic = ("ds/" + pin_or_name).encode("utf-8")
        payload = str(value).encode("utf-8")
        self.client.publish(topic, payload)

    def check_msg(self):
        if self.connected and self.client is not None:
            self.client.check_msg()

    def ping(self):
        if self.connected and self.client is not None:
            self.client.ping()

    def disconnect(self):
        if self.client is not None:
            try:
                self.client.disconnect()
            except Exception:
                pass
        self.connected = False
