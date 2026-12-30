# bin

Build every JavaScript bin a library declares and, for a bin that opts in, a Node single-executable binary beside it.

A bin with a [`sea`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BinConfig-prop-sea) block must also declare the CJS format, because the native binary embeds the CJS script; the phase throws before building anything native when it is missing. The script itself is built by [`/bin/script`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/script/) and the binary by [`/bin/native`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/native/).
