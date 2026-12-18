# Troubleshooting

| Symptom | Try this |
| --- | --- |
| Key rejected | Choose the service that issued it; check project/model access and credit balance. A chat subscription is not an API key. |
| Local server unavailable | Load the model, start the server and confirm the address in [local setup](OLLAMA.md). Keep network exposure limited to your trusted devices. |
| Reply stops | Check the connection and provider limit. Retry deliberately; do not assume incomplete work ran. |
| Photo batch unavailable | Use an image-capable model and check the batch requirements. Reduce the batch before retrying. |
| Paired PC unavailable | Keep the PC reachable, confirm both apps support the same pairing protocol, and review a fresh pairing rather than reusing an expired code. |
| Update cannot install | Check the source and signing certificate. Preserve a backup; never bypass a malware or tampering warning. |

If it persists, use the bug-report template with version, expected behavior and a small fictional example. Remove keys, pairing codes, local paths and personal content. [FAQ](FAQ.md) · [Provider setup](PROVIDERS.md)
