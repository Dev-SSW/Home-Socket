package Homepage.practice.Exception;

import lombok.Getter;
import org.springframework.http.HttpStatus;

/** 이미지 검증/조회/OCI 오류의 상태와 사용자용 메세지를 전달 */
@Getter
public class ImageFailure extends RuntimeException {
    private final HttpStatus status;

    public ImageFailure(HttpStatus status, String message) {
        super(message);
        this.status = status;
    }
}
