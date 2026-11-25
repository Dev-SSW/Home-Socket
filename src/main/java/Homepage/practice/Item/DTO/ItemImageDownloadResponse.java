package Homepage.practice.Item.DTO;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.io.IOException;
import java.io.InputStream;

/** Private 객체 다운로드 응답 */
@Getter
@AllArgsConstructor
public class ItemImageDownloadResponse implements AutoCloseable {
    private final InputStream inputStream;
    private final Long contentLength;
    private final String contentType;

    @Override
    public void close() throws IOException {
        inputStream.close();
    }
}
