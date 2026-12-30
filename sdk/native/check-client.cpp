// External C++ host. Build against the extracted SDK only.
#include <panorama.h>
#include <request.h>
#include <cassert>
#include <cstdio>
#include <fstream>
#include <iterator>
#include <memory>
#include <vector>

static std::vector<uint8_t> read_file(const char *path) {
    std::ifstream input(path, std::ios::binary);
    assert(input);
    return {std::istreambuf_iterator<char>(input), std::istreambuf_iterator<char>()};
}

int main(int argc, char **argv) {
    assert(argc == 3 && pp_abi_version() == PP_ABI_VERSION);
    pp_scene *s = nullptr;
    pp_edition edition{};
    {
        auto bytes = read_file(argv[1]);
        assert(!pp_open_edition(bytes.data(), bytes.size(), 2 << 20, nullptr, nullptr, &edition, &s));
    }
    std::unique_ptr<pp_scene, decltype(&pp_close)> scene(s, pp_close);
    pp_phase holds[64]{};
    pp_request q{};
    {
        auto record = read_file(argv[2]);
        assert(!pp_restore_request(&edition, record.data(), record.size(), holds, &q));
    }
    pp_renderer *r = nullptr;
    assert(!pp_create_renderer(s, &r));
    std::unique_ptr<pp_renderer, decltype(&pp_destroy_renderer)> view(r, pp_destroy_renderer);
    const size_t width = 4 * q.output_width, pitch = width + 20;
    std::vector<uint8_t> rows(q.output_height * pitch, 0x5a);
    pp_target dst{rows.data(), rows.size(), pitch};
    uint64_t bits, change, visual;
    assert(!pp_render(r, &q, &dst, &bits));
    assert(!pp_next_change(s, &q, &change));
    assert(!pp_next_visual_change(s, &q, &visual));
    std::fprintf(stderr, "%llu %llu\n", (unsigned long long)change, (unsigned long long)visual);
    for (unsigned i = 0; i < 64; ++i) {
        if ((bits >> i) & 1) {
            char name[49];
            assert(!pp_event_name(s, i, name));
            std::fprintf(stderr, "%s\n", name);
        }
    }
    for (size_t y = 0; y < q.output_height; ++y) {
        for (size_t j = width; j < pitch; ++j) assert(rows[y * pitch + j] == 0x5a);
        assert(std::fwrite(rows.data() + y * pitch, 1, width, stdout) == width);
    }
}
